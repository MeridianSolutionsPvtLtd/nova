
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException

from nova.settings import settings
from nova.storage.mongo import get_db
from nova.agents.schemas import AgentRunRequest
from nova.agents.service import run_agent_with_quota
from nova.auth.quota import (
    enforce_daily_file_quota,
    get_daily_file_quota_status,
    refund_daily_file_quota,
)

from nova.files.extractors import STATUS_EMPTY, STATUS_FAILED
from nova.files.normalizer import InputNormalizer, IngestionRejected
from nova.files.store import AttachmentStore, new_file_id, write_bytes

logger = logging.getLogger(__name__)

TEAMS_DEPLOYMENTS_COLLECTION = "teams_deployments"
TEAMS_CONVERSATIONS_COLLECTION = "teams_conversations"

MAX_TEAMS_FILES = 5
NEW_CHAT_COMMANDS = {"/new", "/reset", "new chat"}


def _get_value(obj, key, default=None):
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


async def _process_teams_files(files, owner_user_id, thread_id: Optional[str] = None):
    """Download, normalize and persist Teams files using Nova's ingestion pipeline."""

    file_ids = []
    max_per_chat = getattr(settings, "MAX_FILES_PER_CHAT", MAX_TEAMS_FILES)

    if len(files) > max_per_chat:
        raise IngestionRejected(
            f"Maximum {max_per_chat} files allowed per chat.",
            code="max_files_per_chat",
        )

    if thread_id:
        existing_in_thread = await AttachmentStore.count_for_scope(
            user_id=owner_user_id,
            thread_id=thread_id,
        )
        if existing_in_thread + len(files) > max_per_chat:
            raise IngestionRejected(
                f"Maximum {max_per_chat} files allowed per chat. Send /new to start a fresh chat.",
                code="max_files_per_chat",
            )

    quota_status = await get_daily_file_quota_status(owner_user_id)
    if not quota_status.allowed:
        raise IngestionRejected("Your quota has been finished.", code="quota_finished")
    if not quota_status.is_exempt and len(files) > quota_status.remaining:
        raise IngestionRejected(
            f"Your quota has been finished. You can upload at most {quota_status.remaining} more file(s) today.",
            code="quota_finished",
        )

    prepared = []
    for uploaded_file in files:
        downloaded = await uploaded_file.download()

        data = _get_value(downloaded, "bytes")
        filename = (
            _get_value(downloaded, "filename")
            or _get_value(uploaded_file, "filename")
            or "teams_upload"
        )
        content_type = (
            _get_value(downloaded, "content_type")
            or _get_value(uploaded_file, "content_type")
            or ""
        )

        if not isinstance(data, bytes) or not data:
            raise IngestionRejected(
                f"Could not download '{filename}' from Microsoft Teams.",
                code="download_failed",
            )

        file_id = new_file_id()

        # Run the same normalization and security checks as Nova's other uploads.
        attachment = await InputNormalizer.normalize_file(
            data=data,
            filename=filename,
            content_type=content_type,
            user_id=owner_user_id,
            file_id=file_id,
        )
        if attachment.get("extraction_status") in (STATUS_FAILED, STATUS_EMPTY):
            reason = attachment.get("error") or "No readable content could be extracted."
            raise IngestionRejected(
                f"Not able to upload the file '{attachment['filename']}': {reason}",
                code="extraction_failed",
            )
        if thread_id:
            attachment["thread_id"] = thread_id

        prepared.append((file_id, data, attachment))

    for file_id, data, attachment in prepared:
        await enforce_daily_file_quota(owner_user_id, amount=1)
        try:
            stored_path = write_bytes(
                user_id=owner_user_id,
                file_id=file_id,
                filename=attachment["filename"],
                data=data,
            )
            attachment["stored_path"] = stored_path
            await AttachmentStore.save(attachment)
        except Exception:
            await refund_daily_file_quota(owner_user_id, amount=1)
            raise

        file_ids.append(file_id)

        logger.info(
            "Teams file ingested | file_id=%s | filename=%s | status=%s",
            file_id,
            attachment.get("filename"),
            attachment.get("extraction_status"),
        )

    return file_ids


async def process_teams_message(activity, files=None) -> str:
    message = (_get_value(activity, "text", "") or "").strip()
    files = list(files or [])

    # Allow file-only messages.
    if not message and not files:
        return "Please enter a message or attach a file."

    if not message:
        message = "Please analyze the attached file(s)."

    channel_data = _get_value(activity, "channel_data")
    tenant_info = _get_value(channel_data, "tenant")
    tenant_id = _get_value(tenant_info, "id")

    sender = (
        _get_value(activity, "from_")
        or _get_value(activity, "from_property")
    )
    sender_aad_id = _get_value(sender, "aad_object_id")

    logger.info(
        "Teams identity received: tenant_present=%s sender_present=%s",
        bool(tenant_id),
        bool(sender_aad_id),
    )

    if not tenant_id or not sender_aad_id:
        logger.warning("Teams activity is missing tenant or sender identity")
        return "Unable to verify your Microsoft Teams identity."

    db = get_db()

    deployment = await db[TEAMS_DEPLOYMENTS_COLLECTION].find_one({
        "tenant_id": tenant_id,
        "owner_aad_object_id": sender_aad_id,
        "status": "active",
    })

    if not deployment:
        logger.warning("No active Nova deployment found for Teams identity")
        return "No Nova agent is connected to your Microsoft Teams account."

    agent_id = deployment.get("active_agent_id")
    owner_user_id = deployment.get("user_id")

    if not agent_id or not owner_user_id:
        logger.error("Teams deployment is missing agent or owner information")
        return "The Nova Teams connection is incomplete."

    agent = await db["agents"].find_one({
        "agent_id": agent_id,
        "user_id": owner_user_id,
        "agent_kind": "custom",
        "status": "active",
        "teams_integration.status": "connected",
    })

    if not agent:
        logger.warning("Active Teams deployment references unavailable agent")
        return "The connected Nova agent is unavailable or inactive."

    conversation_id = _get_value(
        _get_value(activity, "conversation"),
        "id",
    )
    channel_id = _get_value(activity, "channel_id")

    if not conversation_id:
        logger.warning("Teams activity is missing conversation ID")
        return "Unable to identify this Teams conversation."

    conversations = db[TEAMS_CONVERSATIONS_COLLECTION]

    conversation_filter = {
        "tenant_id": tenant_id,
        "owner_aad_object_id": sender_aad_id,
        "conversation_id": conversation_id,
        "channel_id": channel_id,
        "owner_user_id": owner_user_id,
        "agent_id": agent_id,
    }

    conversation = await conversations.find_one(conversation_filter)
    thread_id = conversation.get("thread_id") if conversation else None

    if not files and message.lower() in NEW_CHAT_COMMANDS:
        await conversations.delete_one(conversation_filter)
        return "Started a new chat session. You can now send messages and upload up to 5 files in this chat."

    # Process attachments only after verifying the Teams deployment, owner, and thread.
    file_ids = []

    if files:
        try:
            file_ids = await _process_teams_files(
                files=files,
                owner_user_id=owner_user_id,
                thread_id=thread_id,
            )

            logger.info(
                "Teams uploaded files successfully processed: %s",
                len(file_ids),
            )

        except IngestionRejected as exc:
            logger.warning(
                "Teams file rejected | code=%s | reason=%s",
                exc.code,
                exc.message,
            )
            if exc.code in {"quota_finished", "max_files_per_chat", "extraction_failed"}:
                return exc.message
            return f"File upload rejected: {exc.message}"

        except HTTPException as exc:
            if exc.status_code == 429:
                return str(exc.detail)
            raise

        except Exception:
            logger.exception("Failed to process Teams file upload")
            return "I couldn't process the uploaded file. Please try uploading it again."

    logger.info(
        "Teams conversation found: %s | Existing thread: %s",
        bool(conversation),
        bool(thread_id),
    )

    request = AgentRunRequest(
        message=message,
        thread_id=thread_id,
        file_ids=file_ids or None,
        payload={"source": "microsoft_teams"},
    )

    try:
        result = await run_agent_with_quota(
            agent_id,
            request,
            owner_user_id,
            tenant_id=owner_user_id,
        )
    except HTTPException as exc:
        if exc.status_code in (400, 422, 429):
            detail = exc.detail
            if isinstance(detail, dict):
                return str(detail.get("message") or detail.get("detail") or "Request limit reached or invalid request.")
            return str(detail)
        raise

    logger.info(
        "Nova execution completed | Input thread: %s | Output thread: %s | Files: %s",
        bool(thread_id),
        bool(result.get("thread_id")),
        len(file_ids),
    )

    response = result.get("response")

    if not response:
        raise RuntimeError("Nova agent returned an empty response")

    new_thread_id = result.get("thread_id") or thread_id

    if new_thread_id:
        now = datetime.now(timezone.utc)

        await conversations.update_one(
            conversation_filter,
            {
                "$set": {
                    "thread_id": new_thread_id,
                    "updated_at": now,
                },
                "$setOnInsert": {
                    "created_at": now,
                },
            },
            upsert=True,
        )

        logger.info(
            "Teams conversation thread saved successfully: %s",
            bool(new_thread_id),
        )
    else:
        logger.warning(
            "Nova did not return a thread ID; conversation thread was not saved"
        )

    return str(response)
