import logging
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from app.mcp.server import mcp_server

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mcp"])

SUPPORTED_PROTOCOL_VERSION = "2024-11-05"


def _jsonrpc_result(req_id: Any, result: Any) -> JSONResponse:
    return JSONResponse(
        content={"jsonrpc": "2.0", "id": req_id, "result": result}
    )


def _jsonrpc_error(req_id: Any, code: int, message: str) -> JSONResponse:
    return JSONResponse(
        content={
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": code, "message": message},
        }
    )


@router.post("/mcp")
async def handle_mcp_jsonrpc(request: Request) -> Response:
    try:
        body = await request.json()
    except Exception:
        return _jsonrpc_error(None, -32700, "Parse error")

    if not isinstance(body, dict) or body.get("jsonrpc") != "2.0":
        return _jsonrpc_error(
            body.get("id") if isinstance(body, dict) else None,
            -32600,
            "Invalid Request",
        )

    req_id = body.get("id")
    method = body.get("method")
    params = body.get("params") or {}
    if not isinstance(method, str) or not isinstance(params, dict):
        return _jsonrpc_error(req_id, -32600, "Invalid Request")

    if method == "notifications/initialized" and req_id is None:
        return Response(status_code=204)

    try:
        if method == "initialize":
            return _jsonrpc_result(
                req_id,
                {
                    "protocolVersion": SUPPORTED_PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": {"listChanged": False},
                        "resources": {"subscribe": False, "listChanged": False},
                        "prompts": {"listChanged": False},
                    },
                    "serverInfo": {
                        "name": "rentledger-bd",
                        "version": "1.0.0",
                    },
                },
            )

        if method == "ping":
            return _jsonrpc_result(req_id, {})

        if method == "tools/list":
            tools = await mcp_server.list_tools()
            return _jsonrpc_result(
                req_id,
                {
                    "tools": [
                        t.model_dump(mode="json", by_alias=True, exclude_none=True)
                        for t in tools
                    ]
                },
            )

        if method == "tools/call":
            name = params.get("name")
            arguments = params.get("arguments") or {}
            if not isinstance(name, str) or not isinstance(arguments, dict):
                return _jsonrpc_error(req_id, -32602, "Invalid params for tools/call")
            result = await mcp_server.call_tool(name, arguments)
            dumped = result.model_dump(mode="json", by_alias=True, exclude_none=True)
            dumped.pop("resultType", None)
            return _jsonrpc_result(req_id, dumped)

        if method == "resources/list":
            resources = await mcp_server.list_resources()
            return _jsonrpc_result(
                req_id,
                {
                    "resources": [
                        r.model_dump(mode="json", by_alias=True, exclude_none=True)
                        for r in resources
                    ]
                },
            )

        if method == "resources/read":
            uri = params.get("uri")
            if not isinstance(uri, str) or not uri.strip():
                return _jsonrpc_error(req_id, -32602, "Missing required parameter: uri")
            contents = list(await mcp_server.read_resource(uri))
            return _jsonrpc_result(
                req_id,
                {
                    "contents": [
                        {
                            "uri": uri,
                            "mimeType": item.mime_type or "text/plain",
                            "text": item.content,
                        }
                        for item in contents
                    ]
                },
            )

        if method == "prompts/list":
            prompts = await mcp_server.list_prompts()
            return _jsonrpc_result(
                req_id,
                {
                    "prompts": [
                        p.model_dump(mode="json", by_alias=True, exclude_none=True)
                        for p in prompts
                    ]
                },
            )

        if method == "prompts/get":
            name = params.get("name")
            arguments = params.get("arguments") or {}
            if not isinstance(name, str) or not isinstance(arguments, dict):
                return _jsonrpc_error(req_id, -32602, "Invalid params for prompts/get")
            result = await mcp_server.get_prompt(name, arguments)
            dumped = result.model_dump(mode="json", by_alias=True, exclude_none=True)
            dumped.pop("resultType", None)
            return _jsonrpc_result(req_id, dumped)

        return _jsonrpc_error(req_id, -32601, f"Method not found: {method}")
    except ValueError as exc:
        return _jsonrpc_error(req_id, -32602, str(exc))
    except Exception as exc:
        logger.exception("MCP JSON-RPC error on %s", method, exc_info=exc)
        return _jsonrpc_error(req_id, -32603, "Internal MCP error")
