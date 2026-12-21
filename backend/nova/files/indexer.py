"""
Document indexing: chunks -> embeddings -> Chroma document collection.

Everything here is synchronous and CPU-bound (embedding) or blocking (Chroma),
so async callers should run it with asyncio.to_thread(). jobs.py does.

Vector metadata (one row per chunk):
    doc_id, chunk_index, page_start, page_end, section, token_count, ocr,
    content_hash, injection_flagged, user_id, filename, embedding_model

Ownership: every read and delete filters on user_id. Do not add a search that
runs without a user_id filter.
"""
import logging
import os
import threading
from typing import Any, Dict, List, Optional, Protocol, Sequence

from nova.files.chunker import Chunk
# Adjust to wherever chroma_store.py lives in your repo:
from nova.memory.vector_store import ChromaDocumentStore, VectorStoreError

logger = logging.getLogger(__name__)

DEFAULT_EMBEDDING_MODEL = os.getenv("DOC_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
# bge v1.5 models retrieve better when the QUERY (not the passages) carries this
# instruction. Set DOC_EMBEDDING_QUERY_PREFIX="" for models that don't use one.
DEFAULT_QUERY_PREFIX = os.getenv(
    "DOC_EMBEDDING_QUERY_PREFIX", "Represent this sentence for searching relevant passages: "
)
EMBED_BATCH_SIZE = int(os.getenv("DOC_EMBED_BATCH_SIZE", "32"))


# ─────────────────────────── Embedders ───────────────────────────
class Embedder(Protocol):
    model_name: str

    def embed_documents(self, texts: Sequence[str]) -> List[List[float]]: ...
    def embed_query(self, text: str) -> List[float]: ...


class SentenceTransformerEmbedder:
    """Local open-source embeddings (sentence-transformers). Loaded lazily, once."""

    def __init__(self, model_name: str = DEFAULT_EMBEDDING_MODEL, query_prefix: str = DEFAULT_QUERY_PREFIX):
        self.model_name = model_name
        self.query_prefix = query_prefix
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        if self._model is None:
            with self._lock:
                if self._model is None:
                    from sentence_transformers import SentenceTransformer
                    logger.info("[INDEX] Loading embedding model %s", self.model_name)
                    self._model = SentenceTransformer(self.model_name)
        return self._model

    def embed_documents(self, texts: Sequence[str]) -> List[List[float]]:
        if not texts:
            return []
        vectors = self._load().encode(
            list(texts), batch_size=EMBED_BATCH_SIZE, normalize_embeddings=True, show_progress_bar=False
        )
        return vectors.tolist()

    def embed_query(self, text: str) -> List[float]:
        vector = self._load().encode(
            [self.query_prefix + text], normalize_embeddings=True, show_progress_bar=False
        )[0]
        return vector.tolist()


_embedder: Optional[Embedder] = None


def get_embedder() -> Embedder:
    global _embedder
    if _embedder is None:
        _embedder = SentenceTransformerEmbedder()
    return _embedder


def set_embedder(embedder: Embedder) -> None:
    """Swap the embedder (hosted API, a different model, or a fake in tests).

    Changing models makes existing vectors incomparable: search() only returns
    chunks embedded with the current model, so re-index after switching.
    """
    global _embedder
    _embedder = embedder


# ─────────────────────────── Index ───────────────────────────
def _doc_filter(doc_id: str, user_id: str) -> Dict[str, Any]:
    if not doc_id or not user_id:
        raise ValueError("doc_id and user_id are required")
    return {"doc_id": doc_id, "user_id": user_id}


class DocumentIndex:
    """Ownership-scoped document vectors."""

    @classmethod
    def index_chunks(
        cls,
        doc_id: str,
        user_id: str,
        chunks: List[Chunk],
        filename: Optional[str] = None,
        embedder: Optional[Embedder] = None,
    ) -> int:
        """Replace all vectors for doc_id with these chunks. Returns chunk count.

        Embeds BEFORE deleting the old vectors, so a failure while embedding
        (the slow, error-prone part) leaves the previous index intact.
        Raises on failure so the job can record the error.
        """
        where = _doc_filter(doc_id, user_id)
        emb = embedder or get_embedder()

        if not chunks:
            ChromaDocumentStore.delete_where(where)
            return 0

        vectors: List[List[float]] = []
        for i in range(0, len(chunks), EMBED_BATCH_SIZE):
            batch = chunks[i:i + EMBED_BATCH_SIZE]
            vectors.extend(emb.embed_documents([c.embedding_text(title=filename) for c in batch]))
        if len(vectors) != len(chunks):
            raise VectorStoreError(f"embedder returned {len(vectors)} vectors for {len(chunks)} chunks")

        ChromaDocumentStore.delete_where(where)   # drop stale chunks from a previous version
        ChromaDocumentStore.upsert_many(
            ids=[c.chunk_id for c in chunks],
            documents=[c.text for c in chunks],
            embeddings=vectors,
            metadatas=[
                c.metadata(user_id=user_id, filename=filename, embedding_model=emb.model_name)
                for c in chunks
            ],
        )
        logger.info("[INDEX] Indexed %s: %d chunks (%s)", doc_id, len(chunks), emb.model_name)
        return len(chunks)

    @classmethod
    def delete_by_doc(cls, doc_id: str, user_id: str) -> None:
        ChromaDocumentStore.delete_where(_doc_filter(doc_id, user_id))

    @classmethod
    def count(cls, doc_id: str, user_id: str) -> int:
        return ChromaDocumentStore.count_where(_doc_filter(doc_id, user_id))

    @classmethod
    def search(
        cls,
        query: str,
        user_id: str,
        doc_ids: Optional[List[str]] = None,
        k: int = 5,
        include_flagged: bool = True,
        embedder: Optional[Embedder] = None,
    ) -> List[Dict[str, Any]]:
        """Top-k chunks for a query, restricted to this user's documents.

        Returned text is UNTRUSTED file content: render it inside the same
        delimited data block the normalizer uses before it reaches an LLM.
        """
        if not user_id or not (query or "").strip():
            return []
        emb = embedder or get_embedder()

        conditions: List[Dict[str, Any]] = [
            {"user_id": {"$eq": user_id}},
            {"embedding_model": {"$eq": emb.model_name}},
        ]
        if doc_ids:
            conditions.append({"doc_id": {"$in": list(doc_ids)}})
        if not include_flagged:
            conditions.append({"injection_flagged": {"$eq": False}})

        hits = ChromaDocumentStore.search(
            emb.embed_query(query), where={"$and": conditions}, limit=k
        )
        results = []
        for h in hits:
            meta = h.get("metadata") or {}
            distance = h.get("distance")
            results.append({
                "text": h.get("text_chunk") or "",
                "doc_id": meta.get("doc_id"),
                "filename": meta.get("filename"),
                "page_start": meta.get("page_start"),
                "page_end": meta.get("page_end"),
                "section": meta.get("section"),
                "chunk_index": meta.get("chunk_index"),
                "ocr": bool(meta.get("ocr")),
                "injection_flagged": bool(meta.get("injection_flagged")),
                # cosine collection: distance = 1 - cosine similarity
                "score": None if distance is None else round(1.0 - float(distance), 4),
            })
        return results