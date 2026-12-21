import logging
import os
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

try:
    import chromadb
except Exception:
    chromadb = None


# One PersistentClient per process, shared by every collection store below.
_client = None
_client_failed = False


def _get_client():
    global _client, _client_failed
    if _client is not None or _client_failed or chromadb is None:
        return _client
    persist_dir = os.getenv("CHROMA_PERSIST_DIR", os.path.join(os.getcwd(), ".chroma"))
    try:
        os.makedirs(persist_dir, exist_ok=True)
        _client = chromadb.PersistentClient(path=persist_dir)
        logger.info("Chroma client initialized at %s.", persist_dir)
    except BaseException as exc:
        # Chroma may raise Rust panic exceptions that do not inherit from Exception.
        _client_failed = True
        _client = None
        logger.error("Chroma client initialization failed: %s", exc)
    return _client


def _where(where: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Translate a simple {field: value} filter into Chroma's operator syntax.

    - {} / None                     -> None
    - {"a": 1}                      -> passed through (Chroma accepts one bare field)
    - {"a": 1, "b": 2}              -> {"$and": [{"a": {"$eq": 1}}, {"b": {"$eq": 2}}]}
    - values that are already operator dicts ({"$in": [...]}) are kept as-is
    - a filter that already starts with "$and"/"$or" is passed through untouched
    """
    if not where:
        return None
    if len(where) == 1:
        return where
    return {"$and": [{k: v if isinstance(v, dict) else {"$eq": v}} for k, v in where.items()]}


class VectorStoreError(RuntimeError):
    """Raised by document-store writes so callers can record why indexing failed."""


class _ChromaCollectionStore:
    """Shared behaviour for one named Chroma collection.

    Subclasses MUST redeclare _collection and _disabled; otherwise they would
    read the parent's cached collection.
    """

    COLLECTION_ENV = ""
    DEFAULT_COLLECTION = ""
    COLLECTION_METADATA: Optional[Dict[str, Any]] = None
    FALLBACK_NOTE = ""

    _collection = None
    _disabled = False

    @classmethod
    def _get_collection(cls):
        if cls._disabled or chromadb is None:
            return None
        if cls._collection is not None:
            return cls._collection

        client = _get_client()
        if client is None:
            cls._disabled = True
            return None
        collection_name = os.getenv(cls.COLLECTION_ENV, cls.DEFAULT_COLLECTION)
        try:
            kwargs = {"name": collection_name}
            if cls.COLLECTION_METADATA:
                kwargs["metadata"] = cls.COLLECTION_METADATA
            cls._collection = client.get_or_create_collection(**kwargs)
            logger.info("Chroma collection ready: %s", collection_name)
            return cls._collection
        except BaseException as exc:
            cls._disabled = True
            cls._collection = None
            logger.error("Chroma collection %s disabled due to initialization failure.%s Error: %s",
                         collection_name, cls.FALLBACK_NOTE, exc)
            return None

    @classmethod
    def is_available(cls) -> bool:
        return cls._get_collection() is not None

    @classmethod
    def upsert(
        cls,
        doc_id: str,
        text: str,
        embedding: List[float],
        metadata: Optional[Dict[str, Any]] = None,
    ) -> bool:
        collection = cls._get_collection()
        if collection is None or not text or not embedding:
            return False
        try:
            collection.upsert(
                ids=[doc_id],
                documents=[text],
                embeddings=[embedding],
                metadatas=[metadata or {}],
            )
            return True
        except BaseException as exc:
            logger.warning("Chroma upsert failed: %s", exc)
            return False

    @classmethod
    def search(
        cls,
        query_embedding: List[float],
        where: Optional[Dict[str, Any]] = None,
        limit: int = 5,
    ) -> List[Dict[str, Any]]:
        collection = cls._get_collection()
        if collection is None or not query_embedding:
            return []
        try:
            result = collection.query(
                query_embeddings=[query_embedding],
                n_results=max(1, limit),
                where=_where(where),
                include=["metadatas", "documents", "distances"],
            )
            documents = (result.get("documents") or [[]])[0]
            metadatas = (result.get("metadatas") or [[]])[0]
            distances = (result.get("distances") or [[]])[0]

            hits = []
            for idx, doc in enumerate(documents):
                hits.append(
                    {
                        "text_chunk": doc or "",
                        "metadata": metadatas[idx] if idx < len(metadatas) else {},
                        "distance": distances[idx] if idx < len(distances) else None,
                    }
                )
            return hits
        except BaseException as exc:
            logger.warning("Chroma search failed: %s", exc)
            return []

    @classmethod
    def delete(cls, where: Optional[Dict[str, Any]] = None) -> bool:
        collection = cls._get_collection()
        if collection is None:
            return False
        try:
            collection.delete(where=_where(where))
            return True
        except BaseException as exc:
            logger.warning("Chroma delete failed: %s", exc)
            return False


class ChromaMemoryStore(_ChromaCollectionStore):
    """Persistent local Chroma vector store for semantic recall. Behaviour unchanged."""

    COLLECTION_ENV = "CHROMA_COLLECTION_NAME"
    DEFAULT_COLLECTION = "agent_arena_memory"
    FALLBACK_NOTE = " Falling back to Mongo vectors."

    _collection = None
    _disabled = False


class ChromaDocumentStore(_ChromaCollectionStore):
    """Chunked uploaded documents for RAG.

    Kept in its own collection so documents can be deleted / re-indexed without
    touching agent memory, and so the two can use different embedding models.
    Cosine distance is set at creation (it cannot be changed afterwards).
    """

    COLLECTION_ENV = "CHROMA_DOCUMENTS_COLLECTION"
    DEFAULT_COLLECTION = "agent_documents"
    COLLECTION_METADATA = {"hnsw:space": "cosine"}

    _collection = None
    _disabled = False

    @classmethod
    def upsert_many(
        cls,
        ids: List[str],
        documents: List[str],
        embeddings: List[List[float]],
        metadatas: List[Dict[str, Any]],
    ) -> int:
        """Batch upsert. Raises VectorStoreError instead of returning False."""
        collection = cls._get_collection()
        if collection is None:
            raise VectorStoreError("Chroma document store is unavailable")
        if not (len(ids) == len(documents) == len(embeddings) == len(metadatas)):
            raise VectorStoreError("upsert_many: argument lengths differ")
        client = _get_client()
        try:
            batch = max(1, min(1000, client.get_max_batch_size() if client else 1000))
        except BaseException:
            batch = 500
        try:
            for i in range(0, len(ids), batch):
                collection.upsert(
                    ids=ids[i:i + batch],
                    documents=documents[i:i + batch],
                    embeddings=embeddings[i:i + batch],
                    metadatas=metadatas[i:i + batch],
                )
        except BaseException as exc:
            raise VectorStoreError(f"Chroma upsert failed: {exc}") from None
        return len(ids)

    @classmethod
    def delete_where(cls, where: Dict[str, Any]) -> None:
        """Delete matching vectors. Raises VectorStoreError. Refuses an empty filter."""
        if not where:
            raise VectorStoreError("Refusing to delete with an empty filter")
        collection = cls._get_collection()
        if collection is None:
            raise VectorStoreError("Chroma document store is unavailable")
        try:
            collection.delete(where=_where(where))
        except BaseException as exc:
            raise VectorStoreError(f"Chroma delete failed: {exc}") from None

    @classmethod
    def count_where(cls, where: Dict[str, Any]) -> int:
        collection = cls._get_collection()
        if collection is None:
            return 0
        try:
            return len(collection.get(where=_where(where), include=[])["ids"])
        except BaseException as exc:
            logger.warning("Chroma count failed: %s", exc)
            return 0