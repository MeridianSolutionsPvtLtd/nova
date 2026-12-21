"""
Attachment routes for custom agent runs.
POST   /api/agents/files                      upload, normalize, queue indexing
GET    /api/agents/files/{file_id}            metadata, preview and indexing status (poll this)
POST   /api/agents/files/{file_id}/reindex    re-queue indexing (retry / model change)
DELETE /api/agents/files/{file_id}            remove bytes, record, pages and vectors

Indexing for the knowledge base (chunk -> embed -> vector store) runs in the
background after upload; the upload response returns immediately with
index_status "queued" and clients poll GET /files/{file_id} until it is
"ready", "failed" or "skipped".

Transport only: authenticate, read bytes, delegate to InputNormalizer, shape the
HTTP response. No extraction logic lives here. The client passes the returned
file_ids into POST /api/agents/{agent_id}/run.

Extraction runs here rather than during the agent run so that guardrails see
file content before any model does, the client learns immediately if a file is
unreadable, and a file can be reused across turns without paying to extract it
again.
"""
import asyncio
import logging
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from azure.core.exceptions import AzureError, ResourceNotFoundError
from fastapi import APIRouter, HTTPException, Depends, File, Form, UploadFile
from fastapi.responses import Response

from nova.settings import settings
from nova.files import InputNormalizer, IngestionRejected
from nova.files.extractors import STATUS_EMPTY, STATUS_FAILED
from nova.files.jobs import INDEX_KINDS, STATUS_PROCESSING, STATUS_QUEUED, enqueue_index
from nova.files.store import AttachmentStore, new_file_id, read_original, store_original
from nova.security.audit import emit_audit_event
from nova.auth.dependencies import get_current_user
from nova.auth.quota import (
    attach_daily_file_quota_headers,
    consume_daily_file_quota,
    get_daily_file_quota_status,
    refund_daily_file_quota,
)

logger = logging.getLogger(__name__)

# Shares the /api/agents prefix with routers/agents.py. Registered before
# agents.router in main.py as defensive ordering only: /files/{file_id} and
# /{agent_id} differ in segment count, so neither order shadows the other today.
router = APIRouter(prefix="/api/agents", tags=["Agents"])


def _is_indexable(attachment: Dict[str, Any]) -> bool:
    return (
        attachment.get("kind") in INDEX_KINDS
        and attachment.get("extraction_status") != STATUS_FAILED   # e.g. blocked for injection
    )


def _client_view(attachment: Dict[str, Any]) -> Dict[str, Any]:
    """public_view plus client-safe indexing state. Never exposes index_error."""
    view = InputNormalizer.public_view(attachment)
    view.update({
        "download_url": f"/api/agents/files/{attachment['file_id']}/download",
        "index_status": attachment.get("index_status"),        # None = not indexable
        "chunk_count": attachment.get("chunk_count"),
        "indexed_at": attachment.get("indexed_at"),
        "index_error": attachment.get("index_error_public"),
        "index_truncated": attachment.get("index_truncated"),
        "ocr_unfilled_pages": attachment.get("ocr_unfilled_pages"),
    })
    return view


async def _queue_indexing(attachment: Dict[str, Any], user_id: str) -> None:
    """Queue background indexing. Never fails the request: the upload already
    succeeded, and a failed enqueue can be retried via /reindex."""
    if not _is_indexable(attachment):
        return
    try:
        await enqueue_index(attachment["file_id"], user_id)
        attachment["index_status"] = STATUS_QUEUED
    except Exception as e:
        logger.error(f"[INGEST] Could not queue indexing for {attachment.get('file_id')}: {e}")


async def _process_single_upload(
    upload: UploadFile,
    user_id: str,
    semaphore: asyncio.Semaphore,
) -> Dict[str, Any]:
    """Read, validate, and extract one upload before quota or storage commitment."""
    filename = upload.filename or "upload"
    try:
        data = await upload.read()
    except Exception as e:
        logger.error(f"[INGEST] Failed to read upload {filename}: {e}")
        return {
            "ok": False,
            "error": {
                "filename": filename,
                "code": "read_failed",
                "detail": f"Not able to upload the file '{filename}': Could not read the file.",
            },
        }
    finally:
        await upload.close()

    if len(data) > InputNormalizer.MAX_ATTACHMENT_BYTES:
        limit_mb = InputNormalizer.MAX_ATTACHMENT_BYTES // (1024 * 1024)
        return {
            "ok": False,
            "error": {
                "filename": filename,
                "code": "file_too_large",
                "detail": f"Not able to upload the file '{filename}': Exceeds the {limit_mb}MB limit.",
            },
        }

    file_id = new_file_id()
    async with semaphore:
        try:
            attachment = await InputNormalizer.normalize_file(
                data,
                filename,
                content_type=upload.content_type or "",
                user_id=user_id,
                file_id=file_id,
                per_user_credentials=False,   # agent traffic uses platform credentials
            )
        except IngestionRejected as e:
            emit_audit_event(
                "agent_file_rejected",
                user_id=user_id,
                filename=filename,
                code=e.code,
                size_bytes=len(data),
            )
            return {
                "ok": False,
                "error": {
                    "filename": filename,
                    "code": e.code,
                    "detail": f"Not able to upload the file '{filename}': {e.message}",
                },
            }
        except Exception as e:
            logger.error(f"[INGEST] Normalization failed for {filename}: {e}", exc_info=True)
            return {
                "ok": False,
                "error": {
                    "filename": filename,
                    "code": "normalization_failed",
                    "detail": f"Not able to upload the file '{filename}'.",
                },
            }

    if attachment.get("extraction_status") in (STATUS_FAILED, STATUS_EMPTY):
        err_code = (
            "extraction_failed"
            if attachment.get("extraction_status") == STATUS_FAILED
            else "empty_content"
        )
        reason = attachment.get("error") or "No readable content could be extracted."
        emit_audit_event(
            "agent_file_rejected",
            user_id=user_id,
            filename=filename,
            code=err_code,
            size_bytes=len(data),
        )
        return {
            "ok": False,
            "error": {
                "filename": filename,
                "code": err_code,
                "detail": f"Not able to upload the file '{filename}': {reason}",
            },
        }

    return {"ok": True, "filename": filename, "data": data, "attachment": attachment}


@router.post("/files")
async def upload_agent_files(
    response: Response,
    files: List[UploadFile] = File(...),
    thread_id: Optional[str] = Form(None),
    chat_id: Optional[str] = Form(None),
    current_user: dict = Depends(get_current_user),
):
    """Upload and normalize one or more attachments for use in a later agent run."""
    user_id = current_user["_id"]

    if not files:
        raise HTTPException(status_code=400, detail="No files were provided.")

    max_per_chat = getattr(settings, "MAX_FILES_PER_CHAT", InputNormalizer.MAX_ATTACHMENTS_PER_REQUEST)
    per_request_limit = min(InputNormalizer.MAX_ATTACHMENTS_PER_REQUEST, max_per_chat)
    if len(files) > per_request_limit:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {max_per_chat} files allowed per chat.",
        )

    if thread_id or chat_id:
        existing_in_scope = await AttachmentStore.count_for_scope(
            user_id=user_id,
            thread_id=thread_id,
            chat_id=chat_id,
        )
        if existing_in_scope + len(files) > max_per_chat:
            raise HTTPException(
                status_code=400,
                detail=f"Maximum {max_per_chat} files allowed per chat.",
            )

    quota_status = await get_daily_file_quota_status(current_user)
    attach_daily_file_quota_headers(response, quota_status)
    if not quota_status.allowed:
        raise HTTPException(
            status_code=429,
            detail="Your quota has been finished.",
            headers={
                "Retry-After": str(quota_status.reset_seconds),
                "X-Daily-File-Limit": str(quota_status.limit),
                "X-Daily-File-Remaining": "0",
                "X-Daily-File-Reset": quota_status.reset_time_iso,
            },
        )
    if not quota_status.is_exempt and len(files) > quota_status.remaining:
        raise HTTPException(
            status_code=429,
            detail=f"Your quota has been finished. You can upload at most {quota_status.remaining} more file(s) today.",
            headers={
                "Retry-After": str(quota_status.reset_seconds),
                "X-Daily-File-Limit": str(quota_status.limit),
                "X-Daily-File-Remaining": str(quota_status.remaining),
                "X-Daily-File-Reset": quota_status.reset_time_iso,
            },
        )

    semaphore = asyncio.Semaphore(4)
    processed = await asyncio.gather(
        *(_process_single_upload(upload, user_id, semaphore) for upload in files)
    )

    results = []
    errors = []
    latest_quota = quota_status

    for item in processed:
        if not item["ok"]:
            errors.append(item["error"])
            continue

        filename = item["filename"]
        data = item["data"]
        attachment = item["attachment"]

        quota_res = await consume_daily_file_quota(current_user, amount=1)
        latest_quota = quota_res
        if not quota_res.allowed:
            errors.append({
                "filename": filename,
                "code": "quota_finished",
                "detail": "Your quota has been finished.",
            })
            break

        file_id = attachment["file_id"]
        if thread_id:
            attachment["thread_id"] = thread_id
        if chat_id:
            attachment["chat_id"] = chat_id

        # A successful upload must have both an original and a Mongo record.
        try:
            attachment.update(
                await asyncio.to_thread(store_original, user_id, file_id, data)
            )
            await AttachmentStore.save(attachment, require_mongo=True)
        except Exception:
            await refund_daily_file_quota(current_user, amount=1)
            logger.exception("[INGEST] Failed to store attachment %s", file_id)
            errors.append({
                "filename": filename,
                "code": "storage_failed",
                "detail": f"Not able to upload the file '{filename}': Could not store file.",
            })
            continue

        await _queue_indexing(attachment, user_id)
        results.append(_client_view(attachment))

    attach_daily_file_quota_headers(response, latest_quota)

    if not results and errors:
        if all(err.get("code") == "quota_finished" for err in errors):
            raise HTTPException(
                status_code=429,
                detail="Your quota has been finished.",
                headers={
                    "Retry-After": str(latest_quota.reset_seconds),
                    "X-Daily-File-Limit": str(latest_quota.limit),
                    "X-Daily-File-Remaining": str(latest_quota.remaining),
                    "X-Daily-File-Reset": latest_quota.reset_time_iso,
                },
            )
        error_summary = errors[0]["detail"] if len(errors) == 1 else "; ".join(e["detail"] for e in errors)
        raise HTTPException(
            status_code=503 if any(error["code"] == "storage_failed" for error in errors) else 400,
            detail=error_summary,
        )

    emit_audit_event(
        "agent_files_uploaded",
        user_id=user_id,
        accepted=len(results),
        rejected=len(errors),
        file_ids=[r["file_id"] for r in results],
    )

    payload: Dict[str, Any] = {"files": results, "errors": errors}
    if errors:
        payload["message"] = "; ".join(e["detail"] for e in errors)
    return payload


@router.get("/files/{file_id}")
async def get_agent_file(file_id: str, current_user: dict = Depends(get_current_user)):
    """Metadata and preview for one attachment owned by the caller."""
    user_id = current_user["_id"]

    attachment = await AttachmentStore.get(file_id, user_id)
    if attachment is None:
        # Same response whether the file does not exist or belongs to someone
        # else: do not leak existence across tenants.
        raise HTTPException(status_code=404, detail="File not found.")
    return _client_view(attachment)


@router.get("/files/{file_id}/download")
async def download_agent_file(file_id: str, current_user: dict = Depends(get_current_user)):
    """Serve the original through an authenticated, stable download URL."""
    attachment = await AttachmentStore.get(file_id, current_user["_id"])
    if attachment is None:
        raise HTTPException(status_code=404, detail="File not found.")
    try:
        data = await asyncio.to_thread(read_original, attachment)
    except (FileNotFoundError, ResourceNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="Original file not found.") from exc
    except (AzureError, OSError) as exc:
        logger.exception("[INGEST] Could not download attachment %s", file_id)
        raise HTTPException(status_code=503, detail="File storage is unavailable.") from exc
    filename = quote(attachment.get("filename") or "attachment", safe="")
    return Response(data, media_type="application/octet-stream", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
        "Cache-Control": "private, no-store",
    })


@router.post("/files/{file_id}/reindex")
async def reindex_agent_file(file_id: str, current_user: dict = Depends(get_current_user)):
    """Re-queue knowledge-base indexing for one owned file."""
    user_id = current_user["_id"]

    attachment = await AttachmentStore.get(file_id, user_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="File not found.")
    if not _is_indexable(attachment):
        raise HTTPException(status_code=400, detail="This file type cannot be indexed.")
    if attachment.get("index_status") in (STATUS_QUEUED, STATUS_PROCESSING):
        # Already pending: report it rather than stacking a second job.
        return {"file_id": file_id, "index_status": attachment["index_status"]}

    await enqueue_index(file_id, user_id)
    emit_audit_event("agent_file_reindex_requested", user_id=user_id, file_id=file_id)
    return {"file_id": file_id, "index_status": STATUS_QUEUED}


@router.delete("/files/{file_id}")
async def delete_agent_file(file_id: str, current_user: dict = Depends(get_current_user)):
    """Remove the stored bytes, attachment record, page sidecar and vectors."""
    user_id = current_user["_id"]

    try:
        deleted = await AttachmentStore.delete(file_id, user_id)
    except AzureError as exc:
        logger.exception("[INGEST] Could not delete attachment %s", file_id)
        raise HTTPException(status_code=503, detail="File storage is unavailable.") from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="File not found.")

    emit_audit_event("agent_file_deleted", user_id=user_id, file_id=file_id)
    return {"status": "deleted", "file_id": file_id}
