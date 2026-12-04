import re
from pathlib import Path

from app.core.exceptions import AppError, BadRequestError
from app.integrations.embeddings.client import EmbeddingClient
from app.modules.knowledge.models import KnowledgeChunk
from app.modules.knowledge.repositories import KnowledgeRepository
from app.modules.knowledge.schemas import (
    IngestResponse,
    KnowledgeChunkResponse,
    KnowledgeSearchResult,
)


def _split_long_section(title: str, body: str, max_chars: int) -> list[tuple[str, str]]:
    if len(body) <= max_chars:
        return [(title, body)]

    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip()]
    chunks: list[tuple[str, str]] = []
    current: list[str] = []
    current_len = 0

    for para in paragraphs:
        if current and current_len + len(para) + 2 > max_chars:
            chunks.append((title, "\n\n".join(current)))
            current = [para]
            current_len = len(para)
        else:
            current.append(para)
            current_len += len(para) + 2

    if current:
        chunks.append((title, "\n\n".join(current)))
    return chunks


def chunk_markdown(
    source_doc: str, text: str, max_chars: int = 1000
) -> list[tuple[str, str]]:
    lines = text.strip().splitlines()
    if not lines:
        return []

    doc_title = source_doc
    intro_lines: list[str] = []
    sections: list[tuple[str, list[str]]] = []
    current_heading: str | None = None
    current_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("# ") and not stripped.startswith("## "):
            doc_title = stripped[2:].strip() or doc_title
            continue
        if stripped.startswith("## "):
            if current_heading is not None:
                sections.append((current_heading, current_lines))
            current_heading = stripped[3:].strip()
            current_lines = [stripped]
            continue
        if current_heading is None:
            intro_lines.append(line)
        else:
            current_lines.append(line)

    if current_heading is not None:
        sections.append((current_heading, current_lines))

    results: list[tuple[str, str]] = []
    intro_text = "\n".join(intro_lines).strip()

    if not sections:
        full_body = f"{doc_title}\n\n{intro_text}".strip() if intro_text else doc_title
        results.extend(_split_long_section(doc_title[:255], full_body, max_chars))
        return results

    for idx, (sec_heading, sec_lines) in enumerate(sections):
        sec_body = "\n".join(sec_lines).strip()
        if idx == 0 and intro_text:
            sec_body = f"{intro_text}\n\n{sec_body}".strip()
        full_title = f"{doc_title} — {sec_heading}"[:255]
        enriched_body = f"# {doc_title}\n{sec_body}".strip()
        results.extend(_split_long_section(full_title, enriched_body, max_chars))

    return results


class KnowledgeService:
    def __init__(
        self,
        repo: KnowledgeRepository,
        embedding_client: EmbeddingClient,
    ) -> None:
        self.repo = repo
        self.embedding_client = embedding_client

    async def list_chunks(self) -> list[KnowledgeChunkResponse]:
        chunks = await self.repo.list_chunks()
        return [KnowledgeChunkResponse.model_validate(chunk) for chunk in chunks]

    async def search_policies(
        self,
        query: str,
        limit: int = 4,
        max_distance: float = 0.55,
    ) -> list[KnowledgeSearchResult]:
        clean_query = query.strip()
        if not clean_query:
            return []

        try:
            query_embedding = await self.embedding_client.embed_query(clean_query)
            matches = await self.repo.search_similar(
                query_embedding=query_embedding,
                limit=limit,
                max_distance=max_distance,
            )
            return [
                KnowledgeSearchResult(
                    id=chunk.id,
                    title=chunk.title,
                    source_doc=chunk.source_doc,
                    chunk_index=chunk.chunk_index,
                    content=chunk.content,
                    distance=round(distance, 4),
                    similarity=round(1.0 - distance, 4),
                )
                for chunk, distance in matches
            ]
        except AppError:
            return await self._keyword_fallback(clean_query, limit=limit)

    async def _keyword_fallback(
        self, query: str, limit: int = 4
    ) -> list[KnowledgeSearchResult]:
        stopwords = {
            "the", "is", "are", "was", "for", "and", "or", "what", "how", "when",
            "can", "do", "you", "your", "our", "policy", "rules", "rule", "about",
            "in", "on", "of", "to", "a", "an", "with", "if", "per", "much",
            "কি", "কী", "কত", "হয়", "হলে", "বা", "ও", "এর", "জন্য", "অনুযায়ী",
        }
        tokens = {
            t for t in re.findall(r"[a-zA-Z0-9\u0980-\u09FF]+", query.lower())
            if len(t) >= 2 and t not in stopwords
        }
        if not tokens:
            return []

        chunks = await self.repo.list_chunks()
        scored: list[tuple[KnowledgeChunk, float]] = []
        for chunk in chunks:
            haystack = f"{chunk.title} {chunk.content}".lower()
            hits = sum(1 for tok in tokens if tok in haystack)
            if hits == 0:
                continue
            score = hits / len(tokens)
            if score >= 0.25 or hits >= 2:
                scored.append((chunk, min(0.95, 0.5 + score * 0.45)))

        scored.sort(key=lambda item: item[1], reverse=True)
        return [
            KnowledgeSearchResult(
                id=chunk.id,
                title=chunk.title,
                source_doc=chunk.source_doc,
                chunk_index=chunk.chunk_index,
                content=chunk.content,
                distance=round(1.0 - sim, 4),
                similarity=round(sim, 4),
            )
            for chunk, sim in scored[:limit]
        ]

    async def ingest_directory(
        self, docs_dir: Path | str = Path("docs/policies")
    ) -> IngestResponse:
        root = Path(docs_dir)
        if not root.is_dir():
            raise BadRequestError(f"Policy directory not found: {root}")

        files = sorted(root.glob("*.md"))
        if not files:
            raise BadRequestError(f"No markdown policy files found in {root}")

        parsed_items: list[tuple[str, int, str, str]] = []
        sources: list[str] = []

        for file_path in files:
            source_doc = file_path.name
            sources.append(source_doc)
            raw_text = file_path.read_text(encoding="utf-8")
            doc_chunks = chunk_markdown(source_doc=source_doc, text=raw_text)
            for idx, (title, content) in enumerate(doc_chunks):
                parsed_items.append((source_doc, idx, title, content))

        if not parsed_items:
            await self.repo.replace_all_chunks([])
            return IngestResponse(
                documents_processed=len(files),
                chunks_stored=0,
                sources=sources,
            )

        texts = [item[3] for item in parsed_items]
        embeddings: list[list[float]] = []
        batch_size = 32
        for i in range(0, len(texts), batch_size):
            batch_vectors = await self.embedding_client.embed_texts(
                texts[i : i + batch_size]
            )
            embeddings.extend(batch_vectors)

        chunk_models = [
            KnowledgeChunk(
                title=title,
                source_doc=source_doc,
                chunk_index=chunk_index,
                content=content,
                embedding=vector,
            )
            for (source_doc, chunk_index, title, content), vector in zip(
                parsed_items, embeddings, strict=True
            )
        ]

        stored_count = await self.repo.replace_all_chunks(chunk_models)
        return IngestResponse(
            documents_processed=len(files),
            chunks_stored=stored_count,
            sources=sources,
        )
