import asyncio
from pathlib import Path

from app.core.database import AsyncSessionLocal
from app.integrations.embeddings.client import EmbeddingClient
from app.modules.knowledge.repositories import KnowledgeRepository
from app.modules.knowledge.services import KnowledgeService


async def run_ingest(docs_dir: Path | str = Path("docs/policies")) -> None:
    embedding_client = EmbeddingClient()
    async with AsyncSessionLocal() as session:
        repo = KnowledgeRepository(session)
        service = KnowledgeService(repo=repo, embedding_client=embedding_client)
        result = await service.ingest_directory(docs_dir=docs_dir)
        print(
            f"Ingested {result.chunks_stored} chunks from "
            f"{result.documents_processed} documents: {', '.join(result.sources)}"
        )


def main() -> None:
    asyncio.run(run_ingest())


if __name__ == "__main__":
    main()
