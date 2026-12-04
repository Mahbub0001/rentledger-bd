from fastapi import APIRouter, Depends

from app.modules.auth.dependencies import get_current_user, require_admin
from app.modules.auth.models import User
from app.modules.knowledge.dependencies import get_knowledge_service
from app.modules.knowledge.schemas import IngestResponse, KnowledgeChunkResponse
from app.modules.knowledge.services import KnowledgeService

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("/chunks", response_model=list[KnowledgeChunkResponse])
async def list_knowledge_chunks(
    _: User = Depends(get_current_user),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> list[KnowledgeChunkResponse]:
    return await service.list_chunks()


@router.post("/ingest", response_model=IngestResponse)
async def ingest_knowledge_policies(
    _: User = Depends(require_admin),
    service: KnowledgeService = Depends(get_knowledge_service),
) -> IngestResponse:
    return await service.ingest_directory()
