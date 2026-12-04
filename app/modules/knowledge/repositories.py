from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.knowledge.models import KnowledgeChunk


class KnowledgeRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_chunks(self) -> list[KnowledgeChunk]:
        stmt = select(KnowledgeChunk).order_by(
            KnowledgeChunk.source_doc.asc(), KnowledgeChunk.chunk_index.asc()
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def replace_all_chunks(self, chunks: list[KnowledgeChunk]) -> int:
        await self.db.execute(delete(KnowledgeChunk))
        if chunks:
            self.db.add_all(chunks)
        await self.db.commit()
        return len(chunks)

    async def search_similar(
        self,
        query_embedding: list[float],
        limit: int = 4,
        max_distance: float = 0.55,
    ) -> list[tuple[KnowledgeChunk, float]]:
        distance_expr = KnowledgeChunk.embedding.cosine_distance(query_embedding).label(
            "distance"
        )
        stmt = select(KnowledgeChunk, distance_expr).order_by(distance_expr.asc()).limit(limit)
        result = await self.db.execute(stmt)
        rows = result.all()
        if not rows:
            return []

        best_distance = float(rows[0][1])
        if best_distance > max_distance:
            return []

        return [
            (chunk, float(dist))
            for chunk, dist in rows
            if float(dist) <= max_distance
        ]
