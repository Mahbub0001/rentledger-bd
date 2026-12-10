from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.mcp.http import router as mcp_router
from app.modules.auth.controllers import router as auth_router
from app.modules.bookings.controllers import router as bookings_router
from app.modules.chat.controllers import router as chat_router
from app.modules.customers.controllers import router as customers_router
from app.modules.equipment.controllers import router as equipment_router
from app.modules.knowledge.controllers import router as knowledge_router

app = FastAPI(
    title="RentLedger BD API",
    version="1.0.0",
    description="Event Equipment Rental Ledger, AI Assistant & MCP Server",
    allow_head=True,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)


@app.api_route("/health", methods=["GET", "HEAD"], tags=["health"])
@app.api_route(f"{settings.API_V1_PREFIX}/health", methods=["GET", "HEAD"], tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
app.include_router(equipment_router, prefix=settings.API_V1_PREFIX)
app.include_router(customers_router, prefix=settings.API_V1_PREFIX)
app.include_router(bookings_router, prefix=settings.API_V1_PREFIX)
app.include_router(knowledge_router, prefix=settings.API_V1_PREFIX)
app.include_router(chat_router, prefix=settings.API_V1_PREFIX)
app.include_router(mcp_router)

frontend_dir = Path("frontend")
if frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")
