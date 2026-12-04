from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.integrations.embeddings.client import EmbeddingClient
from app.modules.knowledge.repositories import KnowledgeRepository
from app.modules.knowledge.services import KnowledgeService


def get_knowledge_repository(db: AsyncSession = Depends(get_db)) -> KnowledgeRepository:
    return KnowledgeRepository(db)


def get_embedding_client() -> EmbeddingClient:
    return EmbeddingClient()


def get_knowledge_service(
    repo: KnowledgeRepository = Depends(get_knowledge_repository),
    embedding_client: EmbeddingClient = Depends(get_embedding_client),
) -> KnowledgeService:
    return KnowledgeService(repo=repo, embedding_client=embedding_client)
