"""
Attachment persistence for the ingestion layer.

Three responsibilities:
  1. Store original bytes in Azure Blob Storage and stage local copies for tools
     that require paths. Older records may still reference local originals.
  2. Store the normalized record so a file_id can be resolved on a later turn
     without re-extracting, and so ownership can be verified.
  3. Store per-page sanitized text (from the normalizer) as a JSON sidecar next
     to the raw bytes, for the chunker. Page text is kept OUT of the Mongo
     record: it would duplicate `text` and large documents could approach
     Mongo's 16MB document limit. The record only carries `pages_stored`.

Ownership is enforced at the query level: get() and get_many() always filter on
user_id, so a guessed or leaked file_id from another tenant resolves to nothing.
Do not add a lookup that resolves a file_id without a user_id.
"""
import asyncio
import json
import logging
import os
import re
import tempfile
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit, urlunsplit

from azure.core.exceptions import ResourceExistsError, ResourceNotFoundError

from nova.files.normalizer import InputNormalizer
from nova.storage.runtime_store import AgentRuntimeStore
from nova.storage.blob_utils import CONTAINER_NAME, get_blob_service_client
from nova.paths import BACKEND_ROOT

logger = logging.getLogger(__name__)

# Mirrors the UPLOADS_DIR convention in main.py. core/ingestion/store.py is two
# levels below the project root.
BASE_DIR = str(BACKEND_ROOT)
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOADS_DIR, exist_ok=True)

COLLECTION_NAME = "agent_attachments"


def _collection():
    """Attachment collection, or None if Mongo is not connected yet."""
    db = getattr(AgentRuntimeStore, "db", None)
    if db is None:
        return None
    return db[COLLECTION_NAME]


async def ensure_indexes() -> None:
    """Call once at startup, next to AgentRuntimeStore.ensure_indexes()."""
    from pymongo import ASCENDING, DESCENDING
    from nova.storage.indexes import ensure_index

    collection = _collection()
    if collection is None:
        logger.warning("[INGEST] Mongo not connected; attachment indexes skipped")
        return
    try:
        await ensure_index(collection, [("user_id", ASCENDING), ("created_at", DESCENDING)], name="ix_attachments_user_created")
        await ensure_index(collection, [("user_id", ASCENDING), ("sha256", ASCENDING)], name="ix_attachments_user_sha256")
        await ensure_index(collection, [("thread_id", ASCENDING), ("created_at", DESCENDING)], name="ix_attachments_thread_created")
        await ensure_index(collection, [("index_status", ASCENDING), ("index_started_at", ASCENDING)], name="ix_attachments_index_status")
        logger.info("[INGEST] Attachment indexes ensured")
    except Exception as e:
        logger.warning(f"[INGEST] Attachment index creation skipped: {e}")


def new_file_id() -> str:
    return f"file_{uuid.uuid4().hex[:16]}"


def agent_knowledge_file_ids(agent: Dict[str, Any]) -> List[str]:
    """Resolve IDs from both current and older agent blueprints."""
    knowledge_files = agent.get("knowledge_files") or []
    if knowledge_files:
        return [item["file_id"] for item in knowledge_files]
    legacy_ids = agent.get("attached_file_ids")
    if not isinstance(legacy_ids, list):
        return []
    return list(dict.fromkeys(
        file_id for file_id in legacy_ids if isinstance(file_id, str) and file_id
    ))[:InputNormalizer.MAX_ATTACHMENTS_PER_REQUEST]


def _user_dir(user_id: str) -> str:
    """
    Per-user upload directory. user_id comes from the JWT rather than the request
    body, but it is still sanitized: a directory name is not a place to trust
    anything.
    """
    safe = "".join(c for c in (user_id or "anon") if c.isalnum() or c in "-_")[:64] or "anon"
    path = os.path.join(UPLOADS_DIR, safe)
    os.makedirs(path, exist_ok=True)
    return path


def write_bytes(user_id: str, file_id: str, filename: str, data: bytes) -> str:
    """Persist raw bytes and return the absolute path. The path is never client supplied."""
    target_dir = _user_dir(user_id)
    stored_name = f"{file_id}_{filename}"[:200]
    path = os.path.join(target_dir, stored_name)
    with open(path, "wb") as buffer:
        buffer.write(data)
    return path


def store_original(user_id: str, file_id: str, data: bytes) -> Dict[str, str]:
    """Upload an immutable original under a server-generated, owner-scoped name."""
    blob_name = f"agent-attachments/{user_id}/{file_id}"
    with get_blob_service_client() as service:
        container = service.get_container_client(CONTAINER_NAME)
        blob = container.get_blob_client(blob_name)
        try:
            blob.upload_blob(data)
        except ResourceNotFoundError:
            try:
                container.create_container()
            except ResourceExistsError:
                pass
            blob.upload_blob(data)
        url = urlsplit(blob.url)
        return {
            "blob_container": CONTAINER_NAME,
            "blob_name": blob_name,
            "blob_url": urlunsplit((url.scheme, url.netloc, url.path, "", "")),
        }


def read_original(attachment: Dict[str, Any]) -> bytes:
    """Read an ownership-checked record from Blob, or from disk for legacy uploads."""
    if attachment.get("blob_name"):
        with get_blob_service_client() as service:
            blob = service.get_blob_client(attachment["blob_container"], attachment["blob_name"])
            return blob.download_blob().readall()
    path = attachment.get("stored_path")
    if not path:
        raise FileNotFoundError("Attachment has no original file")
    with open(path, "rb") as original:
        return original.read()


def _staged_path(attachment: Dict[str, Any]) -> str:
    target_dir = _user_dir(attachment["user_id"])
    # Use the server-issued ID and retain the extension for format detection.
    # A stable path lets pending tool approvals resume in another container.
    extension = os.path.splitext(attachment.get("filename") or "")[1].lower()
    if not re.fullmatch(r"\.[a-z0-9]{1,12}", extension):
        extension = ""
    return os.path.join(target_dir, f"{_safe_file_id(attachment['file_id'])}{extension}")


def stage_original(attachment: Dict[str, Any]) -> Optional[str]:
    """Recreate the disposable tool cache after a container replacement."""
    if not attachment.get("blob_name"):
        path = attachment.get("stored_path")
        return path if path and os.path.isfile(path) else None

    path = _staged_path(attachment)
    if not os.path.isfile(path):
        data = read_original(attachment)
        temporary = tempfile.NamedTemporaryFile(dir=os.path.dirname(path), delete=False)
        try:
            with temporary:
                temporary.write(data)
            os.replace(temporary.name, path)
        finally:
            if os.path.exists(temporary.name):
                os.unlink(temporary.name)
    return path


# ─────────────────────────── Page sidecar files ───────────────────────────
PAGES_SCHEMA_VERSION = 1


def _safe_file_id(file_id: str) -> str:
    """file_id is generated server-side, but it ends up in a path, so sanitize anyway."""
    return "".join(c for c in (file_id or "") if c.isalnum() or c in "-_")[:64]


def pages_path(user_id: str, file_id: str) -> str:
    """Deterministic sidecar location, derived from user_id + file_id only.

    Never stored in or read from the Mongo record, so a tampered record cannot
    point reads or deletes at an arbitrary path.
    """
    safe_id = _safe_file_id(file_id)
    if not safe_id:
        raise ValueError("file_id is required for page storage")
    return os.path.join(_user_dir(user_id), f"{safe_id}.pages.json")


def write_pages(user_id: str, file_id: str, pages: List[Dict[str, Any]]) -> str:
    """Persist sanitized page text atomically and return the path.

    Writes to a temp file then os.replace(), so a crash mid-write never leaves a
    half-written JSON file for the indexer to choke on.
    """
    path = pages_path(user_id, file_id)
    payload = {
        "schema_version": PAGES_SCHEMA_VERSION,
        "file_id": file_id,
        "user_id": user_id,
        "page_count": len(pages),
        "pages": [
            {"page": p.get("page"), "text": p.get("text") or "", "ocr": bool(p.get("ocr"))}
            for p in pages
        ],
    }
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
    os.replace(tmp, path)
    return path


def read_pages(user_id: str, file_id: str) -> Optional[List[Dict[str, Any]]]:
    """Load pages for a file, or None if there are none / the file is unreadable.

    Internal helper: it does NOT check ownership. Callers outside this module
    should use AttachmentStore.get_pages(), which does.
    """
    try:
        path = pages_path(user_id, file_id)
    except ValueError:
        return None
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as fh:
            payload = json.load(fh)
    except (OSError, ValueError) as e:
        logger.warning(f"[INGEST] Could not read pages for {file_id}: {e}")
        return None
    # Defence in depth: the sidecar must belong to the same user/file it was asked for.
    if payload.get("file_id") != file_id or payload.get("user_id") != user_id:
        logger.error(f"[INGEST] Page sidecar ownership mismatch for {file_id}; ignoring")
        return None
    return payload.get("pages") or None


def delete_pages(user_id: str, file_id: str) -> None:
    try:
        path = pages_path(user_id, file_id)
    except ValueError:
        return
    for p in (path, f"{path}.tmp"):
        if os.path.exists(p):
            try:
                os.unlink(p)
            except OSError as e:
                logger.warning(f"[INGEST] Could not remove {p}: {e}")


class AttachmentStore:
    """Ownership-scoped persistence for normalized attachment dicts."""

    @classmethod
    async def save(cls, attachment: Dict[str, Any], *, require_mongo: bool = False) -> Dict[str, Any]:
        """Persist the record to Mongo and any page text to a sidecar file.

        The returned dict is the caller's attachment unchanged (still holding
        `pages`), so an in-process caller can hand pages straight to the
        chunker without reading them back from disk.
        """
        file_id = attachment.get("file_id")
        user_id = attachment.get("user_id")

        # Pages first: the record's `pages_stored` flag must reflect what is on disk.
        pages = attachment.get("pages")
        pages_stored = False
        if pages and file_id and user_id:
            try:
                await asyncio.to_thread(write_pages, user_id, file_id, pages)
                pages_stored = True
            except Exception as e:
                logger.error(f"[INGEST] Failed to persist pages for {file_id}: {e}")
        elif file_id and user_id:
            # Re-save without pages (e.g. a re-upload that is now blocked): drop
            # any stale sidecar so it can't be indexed later.
            await asyncio.to_thread(delete_pages, user_id, file_id)

        collection = _collection()
        if collection is None:
            if require_mongo:
                raise RuntimeError("Attachment storage is unavailable")
            logger.warning(f"[INGEST] Mongo unavailable; attachment {file_id} not persisted")
            return attachment
        try:
            doc = dict(attachment)
            doc.pop("pages", None)          # page text lives in the sidecar, never in Mongo
            doc["pages_stored"] = pages_stored
            doc["_id"] = file_id
            await collection.replace_one({"_id": doc["_id"]}, doc, upsert=True)
        except Exception as e:
            if require_mongo:
                raise
            logger.error(f"[INGEST] Failed to persist attachment {file_id}: {e}")
        return attachment

    @classmethod
    async def get_pages(cls, file_id: str, user_id: str) -> Optional[List[Dict[str, Any]]]:
        """Ownership-checked page lookup for the chunker / indexing job.

        Goes through get() first, so a file_id belonging to another user
        resolves to None even if a sidecar happened to exist.
        """
        attachment = await cls.get(file_id, user_id)
        if attachment is None or not attachment.get("pages_stored"):
            return None
        return await asyncio.to_thread(read_pages, user_id, file_id)

    # ─────────────────────────── Indexing state ───────────────────────────
    @classmethod
    async def update_index_state(cls, file_id: str, user_id: str, **fields: Any) -> bool:
        """$set indexing fields (index_status, chunk_count, ...) on an owned record."""
        collection = _collection()
        if collection is None or not file_id or not user_id or not fields:
            return False
        try:
            result = await collection.update_one({"_id": file_id, "user_id": user_id}, {"$set": fields})
            return bool(result.matched_count)
        except Exception as e:
            logger.warning(f"[INGEST] Failed to update index state for {file_id}: {e}")
            return False

    @classmethod
    async def claim_for_indexing(cls, file_id: str, user_id: str, stale_before: datetime) -> Optional[Dict[str, Any]]:
        """Atomically move a record to 'processing'. Returns it, or None if not claimable.

        Not claimable = not owned by user_id, or already processing and started
        after stale_before (a live job). A 'processing' record older than that
        is treated as a crashed job and can be taken over.
        """
        collection = _collection()
        if collection is None or not file_id or not user_id:
            return None
        result = await collection.update_one(
            {
                "_id": file_id,
                "user_id": user_id,
                "$or": [
                    {"index_status": {"$ne": "processing"}},
                    {"index_started_at": {"$lt": stale_before}},
                ],
            },
            {"$set": {"index_status": "processing", "index_started_at": datetime.now(timezone.utc),
                      "index_error": None}},
        )
        if not result.matched_count:
            return None
        return await cls.get(file_id, user_id)

    @classmethod
    async def find_pending_index(cls, stale_before: datetime, limit: int = 200) -> List[Dict[str, Any]]:
        """Records that are queued, or stuck in processing since before stale_before."""
        collection = _collection()
        if collection is None:
            return []
        cursor = collection.find(
            {"$or": [
                {"index_status": "queued"},
                {"index_status": "processing", "index_started_at": {"$lt": stale_before}},
            ]},
            {"_id": 1, "file_id": 1, "user_id": 1},
        ).limit(limit)
        return [{"file_id": d.get("file_id") or d["_id"], "user_id": d.get("user_id")} async for d in cursor]

    @classmethod
    async def get(cls, file_id: str, user_id: str) -> Optional[Dict[str, Any]]:
        collection = _collection()
        if collection is None or not file_id or not user_id:
            return None
        doc = await collection.find_one({"_id": file_id, "user_id": user_id})
        return _strip_id(doc)

    @classmethod
    async def get_many(cls, file_ids: List[str], user_id: str) -> List[Dict[str, Any]]:
        """
        Resolve file_ids for one user, preserving the caller's ordering.
        Unknown or foreign ids are dropped; the caller compares counts if it
        wants to surface that as an error.
        """
        collection = _collection()
        ids = [f for f in (file_ids or []) if f]
        if collection is None or not ids or not user_id:
            return []

        found = {}
        cursor = collection.find({"_id": {"$in": ids}, "user_id": user_id})
        async for doc in cursor:
            attachment = _strip_id(doc)
            if attachment:
                found[attachment.get("file_id")] = attachment
        return [found[f] for f in ids if f in found]

    @classmethod
    async def get_for_thread(cls, thread_id: str, user_id: str, agent_id: str) -> List[Dict[str, Any]]:
        """Recover owned attachments bound to a continuing agent thread."""
        collection = _collection()
        if collection is None or not thread_id or not user_id or not agent_id:
            return []
        cursor = collection.find(
            {"thread_id": thread_id, "agent_id": agent_id, "user_id": user_id}
        ).sort("created_at", 1)
        results = []
        async for doc in cursor:
            attachment = _strip_id(doc)
            if attachment:
                results.append(attachment)
        return results

    @classmethod
    async def count_for_scope(
        cls,
        *,
        user_id: str,
        thread_id: Optional[str] = None,
        chat_id: Optional[str] = None,
    ) -> int:
        """Count owned attachments already associated with a thread or chat."""
        collection = _collection()
        if collection is None or not user_id:
            return 0
        scope_clauses: List[Dict[str, Any]] = []
        if thread_id:
            scope_clauses.append({"thread_id": thread_id})
        if chat_id:
            scope_clauses.append({"chat_id": chat_id})
        if not scope_clauses:
            return 0
        query: Dict[str, Any] = {"user_id": user_id}
        if len(scope_clauses) == 1:
            query.update(scope_clauses[0])
        else:
            query["$or"] = scope_clauses
        return int(await collection.count_documents(query))

    @classmethod
    async def bind_to_thread(cls, file_ids: List[str], user_id: str, thread_id: str, agent_id: str) -> None:
        """Record which run consumed a file. Used for retention and audit."""
        collection = _collection()
        if collection is None or not file_ids:
            return
        try:
            await collection.update_many(
                {"_id": {"$in": file_ids}, "user_id": user_id},
                {"$set": {"thread_id": thread_id, "agent_id": agent_id}},
            )
        except Exception as e:
            logger.warning(f"[INGEST] Failed to bind attachments to thread {thread_id}: {e}")

    @classmethod
    async def delete(cls, file_id: str, user_id: str) -> bool:
        collection = _collection()
        if collection is None:
            return False

        attachment = await cls.get(file_id, user_id)
        if attachment is None:
            return False

        if attachment.get("blob_name"):
            def delete_original() -> None:
                with get_blob_service_client() as service:
                    blob = service.get_blob_client(attachment["blob_container"], attachment["blob_name"])
                    try:
                        blob.delete_blob()
                    except ResourceNotFoundError:
                        pass

            await asyncio.to_thread(delete_original)

        stored_path = _staged_path(attachment) if attachment.get("blob_name") else attachment.get("stored_path")
        if stored_path and os.path.exists(stored_path):
            try:
                os.unlink(stored_path)
            except OSError as e:
                logger.warning(f"[INGEST] Could not remove {stored_path}: {e}")

        delete_pages(user_id, file_id)
        try:
            # Imported here: indexer pulls in Chroma, and store must import cheaply.
            from nova.files.indexer import DocumentIndex
            await asyncio.to_thread(DocumentIndex.delete_by_doc, file_id, user_id)
        except Exception as e:
            # Don't block deleting the record; orphaned vectors stay owner-scoped
            # and are invisible once the record is gone, but log loudly.
            logger.error(f"[INGEST] Could not delete vectors for {file_id}: {e}")

        result = await collection.delete_one({"_id": file_id, "user_id": user_id})
        return bool(result.deleted_count)


def _strip_id(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Mongo _id duplicates file_id; drop it so the dict matches what the normalizer emits."""
    if not doc:
        return None
    attachment = dict(doc)
    attachment.pop("_id", None)
    return attachment
