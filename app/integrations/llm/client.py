import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.core.config import settings
from app.core.exceptions import AppError

logger = logging.getLogger(__name__)

ToolExecutor = Callable[[str, dict[str, Any]], Awaitable[Any]]


def _sanitize_gemini_schema(schema: Any) -> Any:
    if isinstance(schema, dict):
        cleaned: dict[str, Any] = {}
        for k, v in schema.items():
            if k in {"additionalProperties", "$schema", "default"}:
                continue
            cleaned[k] = _sanitize_gemini_schema(v)
        return cleaned
    if isinstance(schema, list):
        return [_sanitize_gemini_schema(item) for item in schema]
    return schema


def _parse_tool_args(raw_args: Any) -> dict[str, Any]:
    if isinstance(raw_args, dict):
        return raw_args
    if not raw_args or not isinstance(raw_args, str):
        return {}
    try:
        parsed = json.loads(raw_args)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


class LLMClient:
    GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
    GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(
        self,
        provider: str | None = None,
        groq_api_key: str | None = None,
        groq_model: str | None = None,
        gemini_api_key: str | None = None,
        gemini_model: str | None = None,
        timeout: float = 45.0,
    ) -> None:
        self.provider = (provider or settings.LLM_PROVIDER or "groq").strip().lower()
        self.groq_api_key = groq_api_key if groq_api_key is not None else settings.GROQ_API_KEY
        self.groq_model = groq_model or settings.GROQ_MODEL
        self.gemini_api_key = (
            gemini_api_key if gemini_api_key is not None else settings.GEMINI_API_KEY
        )
        self.gemini_model = gemini_model or settings.GEMINI_MODEL
        self.timeout = timeout

    async def chat_with_tools(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_executor: ToolExecutor | None = None,
        max_iterations: int = 5,
        temperature: float = 0.2,
    ) -> tuple[str, list[str]]:
        if self.provider == "gemini":
            return await self._chat_gemini(
                messages=messages,
                tools=tools,
                tool_executor=tool_executor,
                max_iterations=max_iterations,
                temperature=temperature,
            )

        try:
            return await self._chat_groq(
                messages=messages,
                tools=tools,
                tool_executor=tool_executor,
                max_iterations=max_iterations,
                temperature=temperature,
            )
        except AppError:
            if self.gemini_api_key and not self.gemini_api_key.startswith("your_"):
                logger.info("Falling back to Gemini provider after Groq failure")
                return await self._chat_gemini(
                    messages=messages,
                    tools=tools,
                    tool_executor=tool_executor,
                    max_iterations=max_iterations,
                    temperature=temperature,
                )
            raise

    async def _post_json(
        self,
        url: str,
        payload: dict[str, Any],
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(url, json=payload, headers=headers or {})
                response.raise_for_status()
        except httpx.TimeoutException as exc:
            logger.warning("LLM request timed out: %s", exc)
            raise AppError("AI provider request timed out.", status_code=504) from exc
        except httpx.HTTPStatusError as exc:
            logger.warning("LLM provider HTTP error %s", exc.response.status_code)
            raise AppError(
                f"AI provider returned error ({exc.response.status_code}).",
                status_code=502,
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("LLM provider connection error: %s", exc)
            raise AppError("AI provider is unreachable.", status_code=503) from exc

        return response.json()

    async def _execute_tool(
        self,
        tool_executor: ToolExecutor,
        name: str,
        args: dict[str, Any],
        tools_used: list[str],
    ) -> Any:
        if name not in tools_used:
            tools_used.append(name)
        try:
            return await tool_executor(name, args)
        except Exception as exc:
            logger.warning("Tool %s failed: %s", name, exc)
            return {"error": str(exc)}

    async def _chat_groq(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None,
        tool_executor: ToolExecutor | None,
        max_iterations: int,
        temperature: float,
    ) -> tuple[str, list[str]]:
        if not self.groq_api_key:
            raise AppError("GROQ_API_KEY is not configured.", status_code=500)

        headers = {
            "Authorization": f"Bearer {self.groq_api_key}",
            "Content-Type": "application/json",
        }
        working_messages = [dict(m) for m in messages]
        tools_used: list[str] = []

        for _ in range(max_iterations):
            payload: dict[str, Any] = {
                "model": self.groq_model,
                "messages": working_messages,
                "temperature": temperature,
            }
            if tools and tool_executor:
                payload["tools"] = tools
                payload["tool_choice"] = "auto"

            data = await self._post_json(self.GROQ_URL, payload, headers=headers)
            choices = data.get("choices") or []
            if not choices:
                raise AppError("AI provider returned an empty response.", status_code=502)

            message = choices[0].get("message") or {}
            tool_calls = message.get("tool_calls") or []
            if tool_calls and tool_executor:
                working_messages.append(
                    {
                        "role": "assistant",
                        "content": message.get("content") or "",
                        "tool_calls": tool_calls,
                    }
                )
                for tc in tool_calls:
                    fn = tc.get("function") or {}
                    fn_name = str(fn.get("name") or "")
                    fn_args = _parse_tool_args(fn.get("arguments"))
                    result = await self._execute_tool(tool_executor, fn_name, fn_args, tools_used)
                    working_messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc.get("id", ""),
                            "content": json.dumps(result, ensure_ascii=False, default=str),
                        }
                    )
                continue

            return (str(message.get("content") or "").strip(), tools_used)

        final_payload = {
            "model": self.groq_model,
            "messages": working_messages,
            "temperature": temperature,
        }
        data = await self._post_json(self.GROQ_URL, final_payload, headers=headers)
        choices = data.get("choices") or []
        content = choices[0].get("message", {}).get("content", "") if choices else ""
        return (str(content).strip(), tools_used)

    async def _chat_gemini(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None,
        tool_executor: ToolExecutor | None,
        max_iterations: int,
        temperature: float,
    ) -> tuple[str, list[str]]:
        if not self.gemini_api_key:
            raise AppError("GEMINI_API_KEY is not configured.", status_code=500)

        url = f"{self.GEMINI_BASE_URL}/{self.gemini_model}:generateContent?key={self.gemini_api_key}"
        system_parts: list[dict[str, str]] = []
        contents: list[dict[str, Any]] = []

        for msg in messages:
            role = msg.get("role", "user")
            text = str(msg.get("content") or "")
            if role == "system":
                system_parts.append({"text": text})
            else:
                gemini_role = "model" if role == "assistant" else "user"
                contents.append({"role": gemini_role, "parts": [{"text": text}]})

        gemini_tools = None
        if tools and tool_executor:
            declarations = []
            for tool in tools:
                fn = tool.get("function") or {}
                declarations.append(
                    {
                        "name": fn.get("name"),
                        "description": fn.get("description", ""),
                        "parameters": _sanitize_gemini_schema(fn.get("parameters") or {}),
                    }
                )
            gemini_tools = [{"functionDeclarations": declarations}]

        tools_used: list[str] = []

        for _ in range(max_iterations):
            payload: dict[str, Any] = {
                "contents": contents,
                "generationConfig": {"temperature": temperature},
            }
            if system_parts:
                payload["systemInstruction"] = {"parts": system_parts}
            if gemini_tools:
                payload["tools"] = gemini_tools

            data = await self._post_json(url, payload)
            candidates = data.get("candidates") or []
            if not candidates:
                raise AppError("AI provider returned an empty response.", status_code=502)

            model_content = candidates[0].get("content") or {}
            parts = model_content.get("parts") or []
            fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]

            if fn_calls and tool_executor:
                contents.append({"role": "model", "parts": parts})
                response_parts = []
                for fc in fn_calls:
                    fn_name = str(fc.get("name") or "")
                    fn_args = fc.get("args") if isinstance(fc.get("args"), dict) else {}
                    result = await self._execute_tool(tool_executor, fn_name, fn_args, tools_used)
                    if not isinstance(result, dict):
                        result = {"result": result}
                    response_parts.append(
                        {
                            "functionResponse": {
                                "name": fn_name,
                                "response": result,
                            }
                        }
                    )
                contents.append({"role": "user", "parts": response_parts})
                continue

            text_parts = [str(p.get("text") or "") for p in parts if "text" in p]
            return ("\n".join(t for t in text_parts if t).strip(), tools_used)

        final_payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature},
        }
        if system_parts:
            final_payload["systemInstruction"] = {"parts": system_parts}
        data = await self._post_json(url, final_payload)
        candidates = data.get("candidates") or []
        parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
        text_parts = [str(p.get("text") or "") for p in parts if "text" in p]
        return ("\n".join(t for t in text_parts if t).strip(), tools_used)
