from pydantic import BaseModel, ConfigDict


class KnowledgeChunkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    source_doc: str
    chunk_index: int
    content: str


class KnowledgeSearchResult(BaseModel):
    id: int
    title: str
    source_doc: str
    chunk_index: int
    content: str
    distance: float
    similarity: float


class IngestResponse(BaseModel):
    documents_processed: int
    chunks_stored: int
    sources: list[str]
