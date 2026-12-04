from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.integrations.llm.client import LLMClient
from app.modules.chat.repositories import ChatRepository
from app.modules.chat.services import ChatService
from app.modules.knowledge.dependencies import get_knowledge_service
from app.modules.knowledge.services import KnowledgeService


def get_chat_repository(db: AsyncSession = Depends(get_db)) -> ChatRepository:
    return ChatRepository(db)


def get_llm_client() -> LLMClient:
    return LLMClient()


def get_chat_service(
    chat_repo: ChatRepository = Depends(get_chat_repository),
    knowledge_service: KnowledgeService = Depends(get_knowledge_service),
    llm_client: LLMClient = Depends(get_llm_client),
) -> ChatService:
    return ChatService(
        chat_repo=chat_repo,
        knowledge_service=knowledge_service,
        llm_client=llm_client,
    )
