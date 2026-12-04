import logging
from datetime import date
from typing import Any

from app.core.exceptions import AppError
from app.integrations.llm.client import LLMClient
from app.modules.chat.repositories import ChatRepository
from app.modules.chat.schemas import ChatMessage, ChatResponse
from app.modules.knowledge.services import KnowledgeService

logger = logging.getLogger(__name__)

OPENAI_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "check_equipment_availability",
            "description": (
                "Check live equipment inventory, daily rates, deposit per unit, and remaining "
                "available quantity across a date range (YYYY-MM-DD)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "equipment_query": {
                        "type": "string",
                        "description": "Optional equipment name or SKU filter (e.g. 'JBL', 'Chair', 'FX3').",
                    },
                    "start_date": {
                        "type": "string",
                        "description": "Start date in YYYY-MM-DD format. Defaults to today.",
                    },
                    "end_date": {
                        "type": "string",
                        "description": "End date in YYYY-MM-DD format. Defaults to start_date.",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calculate_booking_settlement",
            "description": (
                "Compute the deterministic rental settlement breakdown (rental charge, late fee, "
                "damage charge, deposit applied, net payable or refund in BDT) for a booking code."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "booking_code": {
                        "type": "string",
                        "description": "Booking code such as BK-2026-001.",
                    },
                    "actual_return_date": {
                        "type": "string",
                        "description": "Return date in YYYY-MM-DD format. Defaults to today.",
                    },
                    "damage_charge_bdt": {
                        "type": "integer",
                        "description": "Total damage charge in BDT (default 0).",
                    },
                },
                "required": ["booking_code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_active_bookings",
            "description": (
                "List active bookings (confirmed or checked_out) or filter by status/search query "
                "including overdue status."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {
                        "type": "string",
                        "description": "Optional status filter: confirmed, checked_out, returned, cancelled.",
                    },
                    "search": {
                        "type": "string",
                        "description": "Optional booking code, customer name, or phone search.",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_rental_policies",
            "description": (
                "Semantic search over RentLedger BD shop policy documents (late returns, damage rate card, "
                "deposits, weather/rain canopy rules, cancellations)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Natural language policy question in English or Bangla.",
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Maximum number of chunks to return (1-6).",
                    },
                },
                "required": ["query"],
            },
        },
    },
]


def _build_system_prompt(rag_context_block: str) -> str:
    today_iso = date.today().isoformat()
    return (
        "You are the RentLedger BD AI Assistant for a Dhaka/Chattogram event & AV equipment rental shop.\n"
        f"Today's date is {today_iso}.\n"
        "Capabilities and strict rules:\n"
        "1. Language: You understand and respond fluently in both English and Bangla (বাংলা). Match the user's language.\n"
        "2. Currency: Always express monetary amounts in BDT.\n"
        "3. Live Database Tools: Always call `check_equipment_availability`, `calculate_booking_settlement`, "
        "or `list_active_bookings` when asked about stock availability, rates, active/overdue bookings, or settlement amounts. "
        "Never guess or fabricate inventory counts or calculations.\n"
        "4. Shop Policies (RAG): Use the retrieved Policy Knowledge Base Context below or call `search_rental_policies` "
        "for rules on late returns, damage charges, security deposits, weather/rain canopy, and cancellations.\n"
        "5. Missing Policy Guardrail: If the user asks about a policy or rule and no relevant policy chunks are found "
        "(both the pre-fetched Policy Context and `search_rental_policies` return empty/no match), explicitly state that "
        "nothing relevant was found in the RentLedger BD policy knowledge base. Never invent shop policies.\n"
        "6. Formatting: Keep answers concise using clean bullet points and short bold labels. Avoid wide Markdown tables or HTML tags like <br>.\n\n"
        f"{rag_context_block}"
    )


class ChatService:
    def __init__(
        self,
        chat_repo: ChatRepository,
        knowledge_service: KnowledgeService,
        llm_client: LLMClient,
    ) -> None:
        self.chat_repo = chat_repo
        self.knowledge_service = knowledge_service
        self.llm_client = llm_client

    async def reply(self, messages: list[ChatMessage]) -> ChatResponse:
        last_user_msg = next(
            (m.content for m in reversed(messages) if m.role == "user"),
            messages[-1].content,
        )

        sources: list[str] = []
        rag_lines: list[str] = []

        try:
            rag_results = await self.knowledge_service.search_policies(
                query=last_user_msg, limit=4
            )
            if rag_results:
                rag_lines.append("[Policy Knowledge Base Context]:")
                for item in rag_results:
                    if item.source_doc not in sources:
                        sources.append(item.source_doc)
                    rag_lines.append(
                        f"- Source: {item.source_doc} | {item.title} (similarity={item.similarity}):\n{item.content}"
                    )
            else:
                rag_lines.append(
                    "[Policy Knowledge Base Context]: No relevant policy chunks matched the similarity threshold."
                )
        except AppError as exc:
            logger.warning("Pre-fetch RAG search failed: %s", exc.detail)
            rag_lines.append(
                "[Policy Knowledge Base Context]: Policy vector search is currently unavailable."
            )

        system_prompt = _build_system_prompt("\n".join(rag_lines))
        llm_messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        llm_messages.extend(
            {"role": msg.role, "content": msg.content} for msg in messages
        )

        async def execute_tool(name: str, args: dict[str, Any]) -> Any:
            if name == "check_equipment_availability":
                return await self.chat_repo.check_equipment_availability(
                    equipment_query=str(args.get("equipment_query") or ""),
                    start_date=args.get("start_date"),
                    end_date=args.get("end_date"),
                )
            if name == "calculate_booking_settlement":
                return await self.chat_repo.calculate_booking_settlement(
                    booking_code=str(args.get("booking_code") or ""),
                    actual_return_date=args.get("actual_return_date"),
                    damage_charge_bdt=int(args.get("damage_charge_bdt") or 0),
                )
            if name == "list_active_bookings":
                return await self.chat_repo.list_active_bookings(
                    status=args.get("status"),
                    search=args.get("search"),
                )
            if name == "search_rental_policies":
                query = str(args.get("query") or last_user_msg)
                limit = max(1, min(6, int(args.get("limit") or 4)))
                matches = await self.knowledge_service.search_policies(
                    query=query, limit=limit
                )
                if not matches:
                    return {
                        "found": False,
                        "message": "Nothing relevant was found in the policy knowledge base.",
                        "chunks": [],
                    }
                for m in matches:
                    if m.source_doc not in sources:
                        sources.append(m.source_doc)
                return {
                    "found": True,
                    "chunks": [m.model_dump() for m in matches],
                }
            return {"error": f"Unknown tool: {name}"}

        reply_text, tools_used = await self.llm_client.chat_with_tools(
            messages=llm_messages,
            tools=OPENAI_TOOLS,
            tool_executor=execute_tool,
        )

        return ChatResponse(
            reply=reply_text,
            tools_used=tools_used,
            sources=sources,
        )
