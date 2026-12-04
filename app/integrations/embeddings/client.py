import logging

import httpx

from app.core.config import settings
from app.core.exceptions import AppError

logger = logging.getLogger(__name__)


class EmbeddingClient:
    def __init__(
        self,
        base_url: str | None = None,
        dim: int | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = (base_url or settings.EMBEDDING_SERVICE_URL).rstrip("/")
        self.dim = dim or settings.EMBEDDING_DIM
        self.timeout = timeout

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []

        url = f"{self.base_url}/embed"
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(url, json={"texts": texts})
                response.raise_for_status()
        except httpx.TimeoutException as exc:
            logger.warning("Embedding service timed out: %s", exc)
            raise AppError("Embedding service request timed out.", status_code=504) from exc
        except httpx.HTTPStatusError as exc:
            logger.warning("Embedding service returned HTTP %s", exc.response.status_code)
            raise AppError("Embedding service returned an error.", status_code=502) from exc
        except httpx.HTTPError as exc:
            logger.warning("Embedding service unreachable: %s", exc)
            raise AppError("Embedding service is unavailable.", status_code=503) from exc

        payload = response.json()
        embeddings = payload.get("embeddings")
        if not isinstance(embeddings, list) or len(embeddings) != len(texts):
            raise AppError("Invalid response format from embedding service.", status_code=502)

        for vec in embeddings:
            if not isinstance(vec, list) or len(vec) != self.dim:
                raise AppError(
                    f"Embedding dimension mismatch (expected {self.dim}).",
                    status_code=502,
                )

        return [[float(v) for v in vec] for vec in embeddings]

    async def embed_query(self, text: str) -> list[float]:
        vectors = await self.embed_texts([text])
        return vectors[0]
