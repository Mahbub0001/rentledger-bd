from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from app.core.database import AsyncSessionLocal
from app.integrations.embeddings.client import EmbeddingClient
from app.modules.chat.repositories import ChatRepository
from app.modules.knowledge.repositories import KnowledgeRepository
from app.modules.knowledge.services import KnowledgeService

mcp_server = MCPServer(
    "rentledger-bd",
    instructions=(
        "RentLedger BD MCP server for live equipment availability, booking settlements, "
        "and semantic rental policy search."
    ),
)


@mcp_server.tool()
async def check_equipment_availability(
    equipment_query: str = "",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    """Check live equipment inventory and remaining stock across a date range (YYYY-MM-DD)."""
    async with AsyncSessionLocal() as session:
        repo = ChatRepository(session)
        return await repo.check_equipment_availability(
            equipment_query=equipment_query,
            start_date=start_date,
            end_date=end_date,
        )


@mcp_server.tool()
async def calculate_booking_settlement(
    booking_code: str,
    actual_return_date: str | None = None,
    damage_charge_bdt: int = 0,
) -> dict[str, Any]:
    """Compute rental charge, late fee, damage charge, deposit applied, and net payable/refund in BDT."""
    async with AsyncSessionLocal() as session:
        repo = ChatRepository(session)
        return await repo.calculate_booking_settlement(
            booking_code=booking_code,
            actual_return_date=actual_return_date,
            damage_charge_bdt=damage_charge_bdt,
        )


@mcp_server.tool()
async def search_rental_policies(query: str, limit: int = 4) -> dict[str, Any]:
    """Semantic vector search over RentLedger BD shop policy documents."""
    safe_limit = max(1, min(8, int(limit)))
    async with AsyncSessionLocal() as session:
        service = KnowledgeService(
            repo=KnowledgeRepository(session),
            embedding_client=EmbeddingClient(),
        )
        matches = await service.search_policies(query=query, limit=safe_limit)
        if not matches:
            return {
                "found": False,
                "message": "Nothing relevant was found in the policy knowledge base.",
                "chunks": [],
            }
        return {
            "found": True,
            "chunks": [m.model_dump() for m in matches],
        }


@mcp_server.resource(
    "rentledger://policies/summary",
    name="Shop Policies & Damage Rate Card",
    description="RentLedger BD late return rules, damage rate card, deposits, weather rules, and cancellation policy.",
    mime_type="text/markdown",
)
async def get_policies_summary() -> str:
    async with AsyncSessionLocal() as session:
        chunks = await KnowledgeRepository(session).list_chunks()

    if chunks:
        grouped: dict[str, list[str]] = {}
        for chunk in chunks:
            grouped.setdefault(chunk.source_doc, []).append(chunk.content)
        sections = [
            f"<!-- {doc} -->\n\n" + "\n\n---\n\n".join(parts)
            for doc, parts in grouped.items()
        ]
        return "\n\n".join(sections)

    policy_dir = Path("docs/policies")
    if policy_dir.is_dir():
        files = sorted(policy_dir.glob("*.md"))
        if files:
            return "\n\n---\n\n".join(
                f.read_text(encoding="utf-8").strip() for f in files
            )

    return "No policy documents have been ingested yet."


@mcp_server.prompt(
    name="settlement_dispute_helper",
    description="Draft an itemized, polite return & settlement breakdown for a customer booking.",
)
async def settlement_dispute_helper(
    booking_code: str,
    customer_concern: str = "",
) -> str:
    async with AsyncSessionLocal() as session:
        settlement = await ChatRepository(session).calculate_booking_settlement(
            booking_code=booking_code
        )

    concern_line = (
        f"Customer concern: {customer_concern}\n" if customer_concern.strip() else ""
    )
    return (
        "Draft a clear, polite, itemized return settlement explanation for a RentLedger BD customer "
        "(in English, or bilingual English/Bangla if helpful).\n"
        f"{concern_line}"
        f"Booking & settlement data: {settlement}\n"
        "Explain booked days, daily rates, late fee calculation (if any), damage charges (if any), "
        "security deposit deduction, and final payable or refund amount in BDT."
    )
