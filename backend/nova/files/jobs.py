"""
Background document indexing.

Lifecycle, stored on the attachment record (agent_attachments):

    queued -> processing -> ready | failed | skipped

    index_status        current state
    index_error         reason when failed / skipped, else None (may be internal; log/admin only)
    index_error_public  client-safe version of index_error
    index_queued_at     when enqueue_index() was called
    index_started_at    when a worker claimed it (used to detect crashed jobs)
    indexed_at          when it became ready
    chunk_count         vectors written
    embedding_model     model used, so a model change can trigger re-indexing
    index_truncated     True if the document exceeded INDEX_MAX_CHARS
    ocr_unfilled_pages  scanned pages that were NOT OCR'd (cap reached)

Why the job re-reads the raw file instead of reusing the upload's pages: the
upload path normalizes with MAX_CHARS_PER_FILE (~60k chars, sized for prompts),
so its pages cover only the start of a long document. The job re-normalizes
with indexing limits, through the same InputNormalizer trust boundary.

Runs in-process with asyncio. Every step is idempotent (index_chunks replaces a
document's vectors), so moving to Celery/RQ later only changes how
index_attachment() gets called.
"""
import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

from azure.core.exceptions import ResourceNotFoundError

from nova.files.chunker import chunk_document, chunk_pages
from nova.files.extractors import STATUS_FAILED
from nova.files.indexer import DocumentIndex, get_embedder
from nova.files.normalizer import IngestionRejected, InputNormalizer
from nova.files.store import AttachmentStore, read_original, write_pages

logger = logging.getLogger(__name__)

INDEX_MAX_CHARS = int(os.getenv("INDEX_MAX_CHARS", "2000000"))
INDEX_STALE_MINUTES = int(os.getenv("INDEX_STALE_MINUTES", "30"))
INDEX_MAX_CONCURRENT_JOBS = int(os.getenv("INDEX_MAX_CONCURRENT_JOBS", "2"))
# Kinds whose text is prose worth chunking. Tabular (CSV/XLSX) needs a row-aware
# chunker; audio/image could be added once their extraction quality is known.
INDEX_KINDS = set(filter(None, os.getenv("INDEX_KINDS", "document,text").split(",")))

STATUS_QUEUED = "queued"
STATUS_PROCESSING = "processing"
STATUS_READY = "ready"
STATUS_INDEX_FAILED = "failed"
STATUS_SKIPPED = "skipped"

# Strong refs (un-referenced tasks can be GC'd mid-run), and which file each is for.
_tasks: Dict[asyncio.Task, Tuple[str, str]] = {}
_semaphore: Optional[asyncio.Semaphore] = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sem() -> asyncio.Semaphore:
    # Created lazily so it binds to the running event loop.
    global _semaphore
    if _semaphore is None:
        _semaphore = asyncio.Semaphore(INDEX_MAX_CONCURRENT_JOBS)
    return _semaphore


# ─────────────────────────── Scheduling ───────────────────────────
async def enqueue_index(file_id: str, user_id: str) -> asyncio.Task:
    """Mark a file queued and start indexing in the background. Returns immediately.

    Call from the upload route after AttachmentStore.save().
    """
    await AttachmentStore.update_index_state(
        file_id, user_id, index_status=STATUS_QUEUED, index_queued_at=_now(),
        index_error=None, index_error_public=None,
    )
    return _spawn(file_id, user_id)


def _spawn(file_id: str, user_id: str) -> asyncio.Task:
    task = asyncio.create_task(_run(file_id, user_id), name=f"index:{file_id}")
    _tasks[task] = (file_id, user_id)
    task.add_done_callback(lambda t: _tasks.pop(t, None))
    return task


async def shutdown(timeout: float = 5.0) -> None:
    """Cancel in-flight jobs and put their files back to 'queued'.

    Call from the app's shutdown path. Without it, a job interrupted by a
    restart stays 'processing' until INDEX_STALE_MINUTES pass.
    """
    pending = dict(_tasks)
    if not pending:
        return
    for task in pending:
        task.cancel()
    await asyncio.wait(list(pending), timeout=timeout)
    for file_id, user_id in pending.values():
        await AttachmentStore.update_index_state(
            file_id, user_id, index_status=STATUS_QUEUED, index_started_at=None
        )
    logger.info("[INDEX] Re-queued %d interrupted indexing jobs", len(pending))


async def _run(file_id: str, user_id: str) -> None:
    async with _sem():
        await index_attachment(file_id, user_id)


async def resume_pending(limit: int = 200) -> int:
    """Re-schedule queued jobs and jobs stuck in processing (e.g. after a restart).

    Call once at startup, after Mongo is connected.
    """
    stale_before = _now() - timedelta(minutes=INDEX_STALE_MINUTES)
    pending = await AttachmentStore.find_pending_index(stale_before, limit=limit)
    for item in pending:
        _spawn(item["file_id"], item["user_id"])
    if pending:
        logger.info("[INDEX] Resumed %d pending indexing jobs", len(pending))
    return len(pending)


# ─────────────────────────── The job ───────────────────────────
async def index_attachment(file_id: str, user_id: str) -> Dict[str, Any]:
    """Index one attachment end to end. Never raises; returns the final state."""
    stale_before = _now() - timedelta(minutes=INDEX_STALE_MINUTES)
    record = await AttachmentStore.claim_for_indexing(file_id, user_id, stale_before)
    if record is None:
        # Unknown / foreign file_id, or another worker is already on it.
        return {"index_status": None, "reason": "not claimed"}

    async def finish(**fields) -> Dict[str, Any]:
        # index_error may hold internal detail; index_error_public is safe for
        # clients. Default: the error is already user-facing, so reuse it.
        fields.setdefault("index_error_public", fields.get("index_error"))
        await AttachmentStore.update_index_state(file_id, user_id, **fields)
        return fields

    try:
        if record.get("kind") not in INDEX_KINDS:
            return await finish(index_status=STATUS_SKIPPED,
                                index_error=f"kind '{record.get('kind')}' is not indexed")

        try:
            data = await asyncio.to_thread(read_original, record)
        except (FileNotFoundError, ResourceNotFoundError):
            return await finish(index_status=STATUS_INDEX_FAILED, index_error="original file is missing")

        # Same trust boundary as the upload path, with indexing limits.
        att = await InputNormalizer.normalize_file(
            data,
            record.get("filename") or "upload",
            record.get("mime") or "",
            user_id=user_id,
            file_id=file_id,
            trace_id=f"index:{file_id}",
            max_chars=INDEX_MAX_CHARS,
        )
        if att["extraction_status"] == STATUS_FAILED:
            return await finish(index_status=STATUS_INDEX_FAILED,
                                index_error=att.get("error") or "extraction failed")

        pages = att.get("pages")
        safety = att.get("safety") or {}
        if pages:
            await asyncio.to_thread(write_pages, user_id, file_id, pages)   # full-length sidecar
            chunks = chunk_pages(file_id, pages, flagged_pages=safety.get("injection_pages"))
        else:
            # No page structure (txt, md, docx...): chunk the flat text.
            whole_doc_flagged = safety.get("injection_severity") in ("high", "medium")
            chunks = chunk_document(file_id, [(None, att.get("text") or "")],
                                    flagged_pages={None} if whole_doc_flagged else None)

        if not chunks:
            return await finish(index_status=STATUS_INDEX_FAILED, index_error="no indexable text")

        embedder = get_embedder()
        count = await asyncio.to_thread(
            DocumentIndex.index_chunks, file_id, user_id, chunks, record.get("filename"), embedder
        )
        return await finish(
            index_status=STATUS_READY,
            index_error=None,
            indexed_at=_now(),
            chunk_count=count,
            embedding_model=embedder.model_name,
            index_truncated=bool(att.get("truncated")),
            ocr_unfilled_pages=(att.get("metadata") or {}).get("empty_pages") or [],
            pages_stored=bool(pages),
            page_count=att.get("page_count"),
        )

    except IngestionRejected as e:
        return await finish(index_status=STATUS_INDEX_FAILED, index_error=e.message)
    except Exception as e:
        logger.exception("[INDEX] Indexing failed for %s", file_id)
        return await finish(index_status=STATUS_INDEX_FAILED,
                            index_error=f"{type(e).__name__}: {e}"[:500],
                            index_error_public="Indexing failed due to an internal error. Try re-indexing later.")
