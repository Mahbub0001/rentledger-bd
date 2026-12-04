import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastembed import TextEmbedding
from pydantic import BaseModel

MODEL_NAME = os.getenv(
    "EMBEDDING_MODEL",
    "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
)
EMBEDDING_DIM = 384

_model: TextEmbedding | None = None


def get_model() -> TextEmbedding:
    global _model
    if _model is None:
        _model = TextEmbedding(model_name=MODEL_NAME)
    return _model


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_model()
    yield


app = FastAPI(title="RentLedger Embedding Service", lifespan=lifespan)


class EmbedRequest(BaseModel):
    texts: list[str] | None = None
    input: str | list[str] | None = None


class EmbedResponse(BaseModel):
    embeddings: list[list[float]]
    dim: int


@app.get("/health")
def health() -> dict[str, object]:
    get_model()
    return {"status": "ok", "model": MODEL_NAME, "dim": EMBEDDING_DIM}


@app.post("/embed", response_model=EmbedResponse)
def embed(payload: EmbedRequest) -> EmbedResponse:
    if payload.texts is not None:
        items = payload.texts
    elif payload.input is not None:
        items = [payload.input] if isinstance(payload.input, str) else payload.input
    else:
        raise HTTPException(
            status_code=422,
            detail="Either 'texts' or 'input' must be provided",
        )

    if not items:
        return EmbedResponse(embeddings=[], dim=EMBEDDING_DIM)

    model = get_model()
    vectors = [vec.tolist() for vec in model.embed(items)]
    dim = len(vectors[0]) if vectors else EMBEDDING_DIM
    return EmbedResponse(embeddings=vectors, dim=dim)
