"""Service layer for agent website publication management and token hashing."""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException, status
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from nova.storage.mongo import get_db
from nova.agent_hub.publishing.schemas import (
    AgentPublicationCreateRequest,
    AgentPublicationResponse,
    AgentPublicationUpdateRequest,
    TokenRotationResponse,
)
from nova.observability.logger import get_logger

logger = get_logger(__name__)

PUBLICATIONS_COLLECTION = "agent_publications"
VISITOR_SESSIONS_COLLECTION = "visitor_sessions"
PUBLIC_THREADS_COLLECTION = "public_threads"
DEFAULT_PUBLIC_BASE_URL = "https://nova.meridian.com"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _serialize_datetime(val: Any) -> Optional[str]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.isoformat()
    return str(val)


def _collection():
    db = get_db()
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable",
        )
    return db[PUBLICATIONS_COLLECTION]


def _visitor_sessions_collection():
    db = get_db()
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable",
        )
    return db[VISITOR_SESSIONS_COLLECTION]


def _public_threads_collection():
    db = get_db()
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable",
        )
    return db[PUBLIC_THREADS_COLLECTION]


async def ensure_publication_indexes() -> None:
    """Ensure MongoDB indexes for publications, visitor sessions, and public threads."""
    try:
        col = _collection()
        from nova.storage.indexes import ensure_index

        # Ensure compound index on (agent_id, channel) for website publications
        try:
            info = await col.index_information()
            if "uq_agent_publications_agent_id" in info:
                await col.drop_index("uq_agent_publications_agent_id")
            if "uq_agent_publications_token_hash" in info and not info["uq_agent_publications_token_hash"].get("sparse"):
                await col.drop_index("uq_agent_publications_token_hash")
            # Backfill legacy publications lacking channel
            await col.update_many(
                {"channel": {"$exists": False}},
                {"$set": {"channel": "website"}},
            )
        except Exception as e:
            logger.debug(f"Index migration notice: {e}")

        await ensure_index(
            col,
            [("agent_id", 1), ("channel", 1)],
            unique=True,
            name="uq_agent_publications_agent_channel",
        )
        await ensure_index(
            col,
            "token_hash",
            unique=True,
            sparse=True,
            name="uq_agent_publications_token_hash",
        )
        await ensure_index(
            col,
            [("owner_id", 1), ("status", 1)],
            name="ix_agent_publications_owner_status",
        )
        await ensure_index(
            col,
            [("channel", 1), ("status", 1)],
            name="ix_agent_publications_channel_status",
        )

        db = get_db()
        if db is not None:
            # Visitor sessions TTL index (expires after 24h default)
            sess_col = db[VISITOR_SESSIONS_COLLECTION]
            await ensure_index(sess_col, "session_id", unique=True, name="uq_visitor_sessions_session_id")
            await ensure_index(
                sess_col,
                [("expires_at", 1)],
                expireAfterSeconds=0,
                name="ttl_visitor_sessions_expires_at",
            )
            await ensure_index(
                sess_col,
                [("publication_id", 1), ("session_id", 1)],
                name="ix_visitor_sessions_pub_session",
            )

            # Public threads TTL index (expires after 30d default)
            threads_col = db[PUBLIC_THREADS_COLLECTION]
            await ensure_index(threads_col, "thread_id", unique=True, name="uq_public_threads_thread_id")
            await ensure_index(
                threads_col,
                [("expires_at", 1)],
                expireAfterSeconds=0,
                name="ttl_public_threads_expires_at",
            )
            await ensure_index(
                threads_col,
                [("publication_id", 1), ("thread_id", 1)],
                name="ix_public_threads_pub_thread",
            )

        logger.info("Publication, visitor session, and public thread indexes initialized successfully")
    except Exception as exc:
        logger.error(f"Failed to initialize publication indexes: {exc}", exc_info=True)


def generate_publication_token() -> str:
    """Generate a high-entropy, cryptographically secure publication token with 256 bits of entropy."""
    token_entropy = secrets.token_urlsafe(32)
    return f"pub_live_{token_entropy}"


def hash_publication_token(token: str) -> str:
    """Compute the SHA-256 digest of a public token for safe storage at rest."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def mask_publication_token(token: str) -> str:
    """Mask a token for safe display in owner management views."""
    if not token or len(token) < 16:
        return "pub_live_***"
    return f"{token[:12]}...{token[-4:]}"


def generate_embed_snippets(
    token_or_masked: str,
    appearance: dict[str, Any],
    base_url: str = "",
) -> dict[str, str]:
    """Generate embed code snippets (script tag, iframe, and standalone URL)."""
    host = (base_url or DEFAULT_PUBLIC_BASE_URL).rstrip("/")
    # Clean host protocol for snippet generation
    title = str(appearance.get("agent_title") or "Meridian Nova Agent")
    color = str(appearance.get("primary_color") or "#0066FF")
    position = str(appearance.get("widget_position") or "bottom-right")
    theme = str(appearance.get("theme") or "light")
    mode = str(appearance.get("widget_mode") or "floating")

    clean_color = color.replace("#", "")
    token_param = token_or_masked or "pub_live_preview"
    standalone_url = f"{host}/embed/{token_param}?mode={mode}&theme={theme}&color={clean_color}"

    script = (
        f'<!-- PREVIEW ONLY: Meridian Nova Agent Widget Prototype -->\n'
        f'<!-- Note: The loader script /widget.js is scheduled for a future release; this snippet illustrates integration schema. -->\n'
        f'<script\n'
        f'  src="{host}/widget.js"\n'
        f'  data-agent-token="{token_param}"\n'
        f'  data-color="{color}"\n'
        f'  data-position="{position}"\n'
        f'  data-theme="{theme}"\n'
        f'  async>\n'
        f'</script>'
    )

    iframe = (
        f'<!-- PREVIEW ONLY: Meridian Nova Embedded Chat Panel Prototype -->\n'
        f'<iframe\n'
        f'  src="{standalone_url}"\n'
        f'  width="100%"\n'
        f'  height="640"\n'
        f'  style="border: 1px solid #E2E8F0; border-radius: 16px; max-width: 440px;"\n'
        f'  allow="clipboard-write"\n'
        f'  title="{title}">\n'
        f'</iframe>'
    )

    return {
        "script": script,
        "iframe": iframe,
        "standalone_url": standalone_url,
    }


def serialize_publication(
    doc: dict[str, Any],
    raw_token: Optional[str] = None,
    base_url: str = "",
) -> AgentPublicationResponse:
    """Convert an internal MongoDB publication document into an API response schema."""
    appearance = doc.get("appearance", {})
    security = doc.get("security_policy", {})
    rate_limits = security.get("rate_limits", {})

    token_for_snippets = raw_token or doc.get("token_masked", "pub_live_***")
    snippets = generate_embed_snippets(token_for_snippets, appearance, base_url)

    return AgentPublicationResponse(
        publication_id=str(doc.get("_id") or ""),
        agent_id=str(doc.get("agent_id") or ""),
        status=doc.get("status", "active"),
        channel=doc.get("channel", "website"),
        publish_token=raw_token,
        token_masked=doc.get("token_masked", "pub_live_***"),
        widget_mode=appearance.get("widget_mode", "floating"),
        theme=appearance.get("theme", "light"),
        primary_color=appearance.get("primary_color", "#0066FF"),
        agent_title=appearance.get("agent_title") or "",
        greeting_message=appearance.get("greeting_message", "Hello! How can I assist you today?"),
        placeholder_text=appearance.get("placeholder_text", "Ask a question or type a command…"),
        widget_position=appearance.get("widget_position", "bottom-right"),
        allowed_origins=security.get("allowed_origins", []),
        allowed_tools=security.get("allowed_tools", []),
        rate_limits={
            "requests_per_minute_session": rate_limits.get("requests_per_minute_session", 15),
            "requests_per_minute_publication": rate_limits.get("requests_per_minute_publication", 120),
            "daily_quota": rate_limits.get("daily_quota", 2000),
        },
        show_powered_by=appearance.get("show_powered_by", True),
        embed_snippets=snippets,
        created_at=_serialize_datetime(doc.get("created_at")),
        updated_at=_serialize_datetime(doc.get("updated_at")),
        rotated_at=_serialize_datetime(doc.get("rotated_at")),
        revoked_at=_serialize_datetime(doc.get("revoked_at")),
    )


async def create_publication(
    agent: dict[str, Any],
    body: AgentPublicationCreateRequest,
    owner_id: str,
    base_url: str = "",
) -> AgentPublicationResponse:
    """
    Creates a new website publication for an agent owned by the user.
    Generates a high-entropy token, stores only its SHA-256 hash, and returns
    the plaintext token in the response.
    """
    col = _collection()
    agent_id = str(agent.get("agent_id") or "")

    existing = await col.find_one({"agent_id": agent_id, "channel": body.channel})
    if existing:
        if existing.get("status") in {"active", "disabled"}:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A publication already exists for this agent. Use PATCH to update settings or POST /rotate-token to cycle credentials.",
            )
        # If existing record was revoked, delete it first to permit clean recreation
        await col.delete_one({"_id": existing["_id"]})

    raw_token = generate_publication_token()
    token_hash = hash_publication_token(raw_token)
    token_masked = mask_publication_token(raw_token)
    now = _utcnow()

    # Default agent_title to agent name if not provided
    resolved_title = body.agent_title or str(agent.get("name") or "Meridian Nova Agent")

    appearance_data = {
        "widget_mode": body.widget_mode,
        "theme": body.theme,
        "primary_color": body.primary_color,
        "agent_title": resolved_title,
        "greeting_message": body.greeting_message,
        "placeholder_text": body.placeholder_text,
        "widget_position": body.widget_position,
        "show_powered_by": body.show_powered_by,
    }

    security_data = {
        "allowed_origins": body.allowed_origins,
        "allowed_tools": [],  # Strictly enforced empty list for MVP
        "rate_limits": body.rate_limits.model_dump(),
    }

    doc = {
        "agent_id": agent_id,
        "owner_id": str(owner_id),
        "token_hash": token_hash,
        "token_masked": token_masked,
        "status": "active",
        "channel": body.channel,
        "appearance": appearance_data,
        "security_policy": security_data,
        "turn_count_today": 0,
        "quota_reset_at": now,
        "token_version": 1,
        "created_at": now,
        "updated_at": now,
        "rotated_at": None,
        "revoked_at": None,
    }

    try:
        result = await col.insert_one(doc)
        doc["_id"] = result.inserted_id
    except PyMongoError as exc:
        err_msg = str(exc).lower()
        if getattr(exc, "code", None) == 11000 or "duplicate key" in err_msg or "e11000" in err_msg:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A publication already exists for this agent. Use PATCH to update settings or POST /rotate-token to cycle credentials.",
            ) from exc
        logger.error(f"Failed to create publication document: {exc}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to persist publication record",
        ) from exc

    return serialize_publication(doc, raw_token=raw_token, base_url=base_url)


async def get_publication_by_agent(
    agent_id: str,
    owner_id: str,
    base_url: str = "",
) -> AgentPublicationResponse:
    """Retrieves current publication settings for an owned agent."""
    col = _collection()
    doc = await col.find_one({"agent_id": agent_id, "owner_id": str(owner_id), "channel": "website"})
    if not doc or doc.get("status") == "revoked":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active publication found for this agent.",
        )
    return serialize_publication(doc, raw_token=None, base_url=base_url)


async def update_publication(
    agent_id: str,
    body: AgentPublicationUpdateRequest,
    owner_id: str,
    base_url: str = "",
) -> AgentPublicationResponse:
    """Updates appearance, origin policies, rate limits, or status of an existing publication."""
    col = _collection()
    doc = await col.find_one({"agent_id": agent_id, "owner_id": str(owner_id), "channel": "website"})
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Publication not found.",
        )

    if doc.get("status") == "revoked":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This publication has been revoked and cannot be updated. Create a new publication instead.",
        )

    # Check for public tools rejection
    if body.allowed_tools:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Public tools cannot be enabled in this release; allowed_tools must be empty",
        )

    updates: dict[str, Any] = {"updated_at": _utcnow()}

    if body.status is not None:
        updates["status"] = body.status

    # Partial update for appearance
    appearance_updates = {}
    if body.widget_mode is not None:
        appearance_updates["appearance.widget_mode"] = body.widget_mode
    if body.theme is not None:
        appearance_updates["appearance.theme"] = body.theme
    if body.primary_color is not None:
        appearance_updates["appearance.primary_color"] = body.primary_color
    if body.agent_title is not None:
        appearance_updates["appearance.agent_title"] = body.agent_title
    if body.greeting_message is not None:
        appearance_updates["appearance.greeting_message"] = body.greeting_message
    if body.placeholder_text is not None:
        appearance_updates["appearance.placeholder_text"] = body.placeholder_text
    if body.widget_position is not None:
        appearance_updates["appearance.widget_position"] = body.widget_position
    if body.show_powered_by is not None:
        appearance_updates["appearance.show_powered_by"] = body.show_powered_by

    updates.update(appearance_updates)

    # Partial update for security_policy
    if body.allowed_origins is not None:
        updates["security_policy.allowed_origins"] = body.allowed_origins
    if body.rate_limits is not None:
        updates["security_policy.rate_limits"] = body.rate_limits.model_dump()

    try:
        updated = await col.find_one_and_update(
            {"_id": doc["_id"]},
            {"$set": updates},
            return_document=ReturnDocument.AFTER,
        )
    except PyMongoError as exc:
        logger.error(f"Failed to update publication: {exc}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database update failed",
        ) from exc

    return serialize_publication(updated, raw_token=None, base_url=base_url)


async def rotate_publication_token(
    agent_id: str,
    owner_id: str,
    base_url: str = "",
) -> TokenRotationResponse:
    """
    Rotates the publication token for an owned agent.
    Immediately invalidates the previous token hash and returns the new plaintext token.
    """
    col = _collection()
    doc = await col.find_one({"agent_id": agent_id, "owner_id": str(owner_id), "channel": "website"})
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Publication not found.",
        )

    if doc.get("status") == "revoked":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Cannot rotate token for a revoked publication.",
        )

    new_raw_token = generate_publication_token()
    new_token_hash = hash_publication_token(new_raw_token)
    new_token_masked = mask_publication_token(new_raw_token)
    now = _utcnow()

    try:
        updated = await col.find_one_and_update(
            {"_id": doc["_id"]},
            {
                "$set": {
                    "token_hash": new_token_hash,
                    "token_masked": new_token_masked,
                    "rotated_at": now,
                    "updated_at": now,
                },
                "$inc": {
                    "token_version": 1,
                },
            },
            return_document=ReturnDocument.AFTER,
        )
    except PyMongoError as exc:
        logger.error(f"Failed to rotate publication token: {exc}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Token rotation failed",
        ) from exc

    snippets = generate_embed_snippets(new_raw_token, updated.get("appearance", {}), base_url)

    return TokenRotationResponse(
        publication_id=str(updated["_id"]),
        agent_id=str(updated["agent_id"]),
        status=updated.get("status", "active"),
        new_publish_token=new_raw_token,
        token_masked=new_token_masked,
        embed_snippets=snippets,
        rotated_at=_serialize_datetime(now) or "",
        previous_token_status="revoked",
    )


async def revoke_publication(
    agent_id: str,
    owner_id: str,
) -> None:
    """
    Revokes public access for an agent.
    Marks status as 'revoked' and prevents further visitor access.
    """
    col = _collection()
    doc = await col.find_one({"agent_id": agent_id, "owner_id": str(owner_id), "channel": "website"})
    if not doc or doc.get("status") == "revoked":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Publication not found.",
        )

    now = _utcnow()
    try:
        await col.update_one(
            {"_id": doc["_id"]},
            {
                "$set": {
                    "status": "revoked",
                    "revoked_at": now,
                    "updated_at": now,
                }
            },
        )
    except PyMongoError as exc:
        logger.error(f"Failed to revoke publication: {exc}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Publication revocation failed",
        ) from exc
