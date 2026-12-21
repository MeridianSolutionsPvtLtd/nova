"""
nova/auth/quota.py
Atomic daily query quota management and enforcement across all AI services and agents.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from bson import ObjectId
from fastapi import Depends, HTTPException, Request, Response, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from nova.settings import settings
from nova.storage.mongo import (
    get_db,
    get_daily_file_usage_collection,
    get_daily_usage_collection,
    get_daily_web_search_usage_collection,
    get_users_collection,
)
from nova.auth.dependencies import get_current_user
from nova.observability.logger import get_logger

logger = get_logger(__name__)


@dataclass(frozen=True)
class DailyQuotaResult:
    allowed: bool
    used: int
    limit: int
    remaining: int
    reset_seconds: int
    reset_time_iso: str
    is_exempt: bool = False


def get_today_utc() -> str:
    """Return the current UTC date string (YYYY-MM-DD)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def get_midnight_reset_info() -> tuple[int, str, datetime]:
    """Calculate seconds until next midnight UTC, reset ISO timestamp, and expiration datetime."""
    now = datetime.now(timezone.utc)
    midnight_utc = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    reset_seconds = max(1, int((midnight_utc - now).total_seconds()))
    # Keep document for 30 days for historical metrics and TTL cleanup
    expire_at = now + timedelta(days=30)
    return reset_seconds, midnight_utc.isoformat(), expire_at


def _is_admin_user(user: dict) -> bool:
    """Check if the user has administrative privileges."""
    if not getattr(settings, "EXEMPT_ADMINS_FROM_DAILY_LIMIT", True):
        return False
    if user.get("is_admin") is True:
        return True
    roles = user.get("roles") or []
    return "admin" in roles


def _resolve_quota_collection(
    getter_fn: Any,
    fallback_name: str,
    db_collection: Optional[Any],
) -> Optional[Any]:
    """Resolve the MongoDB collection for quota tracking, falling back to get_db()."""
    if db_collection is not None:
        return db_collection
    try:
        collection = getter_fn()
        if collection is not None:
            return collection
    except Exception:
        pass
    db = get_db()
    if db is not None:
        return db[fallback_name]
    return None


async def _consume_daily_counter(
    user: dict,
    *,
    limit: int,
    enabled: bool,
    count_field: str,
    getter_fn: Any,
    fallback_name: str,
    amount: int = 1,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Atomically check and consume `amount` units from a user's daily quota."""
    reset_seconds, reset_iso, expire_at = get_midnight_reset_info()

    if not enabled or _is_admin_user(user):
        return DailyQuotaResult(
            allowed=True,
            used=0,
            limit=limit,
            remaining=limit,
            reset_seconds=reset_seconds,
            reset_time_iso=reset_iso,
            is_exempt=True,
        )

    if amount <= 0:
        return await _get_daily_counter_status(
            user,
            limit=limit,
            enabled=enabled,
            count_field=count_field,
            getter_fn=getter_fn,
            fallback_name=fallback_name,
            db_collection=db_collection,
        )

    user_id = str(user.get("_id") or user.get("id"))
    today = get_today_utc()
    now_iso = datetime.now(timezone.utc).isoformat()

    collection = _resolve_quota_collection(getter_fn, fallback_name, db_collection)
    if collection is None:
        logger.error("Database connection unavailable for daily quota tracking; failing closed for safety.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database service unavailable for quota verification.",
        )

    if amount <= limit:
        doc = await collection.find_one_and_update(
            {
                "user_id": user_id,
                "date": today,
                count_field: {"$lt": limit - amount + 1},
            },
            {
                "$inc": {count_field: amount},
                "$set": {
                    "last_query_at": now_iso,
                    "limit": limit,
                    "expire_at": expire_at,
                },
            },
            return_document=ReturnDocument.AFTER,
        )

        if doc is not None:
            used = int(doc.get(count_field, amount))
            remaining = max(0, limit - used)
            return DailyQuotaResult(
                allowed=True,
                used=used,
                limit=limit,
                remaining=remaining,
                reset_seconds=reset_seconds,
                reset_time_iso=reset_iso,
            )

    existing = await collection.find_one({"user_id": user_id, "date": today})

    if existing is None:
        if amount > limit:
            return DailyQuotaResult(
                allowed=False,
                used=0,
                limit=limit,
                remaining=limit,
                reset_seconds=reset_seconds,
                reset_time_iso=reset_iso,
            )
        try:
            await collection.insert_one({
                "user_id": user_id,
                "date": today,
                count_field: amount,
                "limit": limit,
                "created_at": now_iso,
                "last_query_at": now_iso,
                "expire_at": expire_at,
            })
            return DailyQuotaResult(
                allowed=True,
                used=amount,
                limit=limit,
                remaining=max(0, limit - amount),
                reset_seconds=reset_seconds,
                reset_time_iso=reset_iso,
            )
        except DuplicateKeyError:
            return await _consume_daily_counter(
                user,
                limit=limit,
                enabled=enabled,
                count_field=count_field,
                getter_fn=getter_fn,
                fallback_name=fallback_name,
                amount=amount,
                db_collection=collection,
            )

    used = int(existing.get(count_field, 0))
    remaining = max(0, limit - used)
    return DailyQuotaResult(
        allowed=False,
        used=used,
        limit=limit,
        remaining=remaining,
        reset_seconds=reset_seconds,
        reset_time_iso=reset_iso,
    )


async def _get_daily_counter_status(
    user: dict,
    *,
    limit: int,
    enabled: bool,
    count_field: str,
    getter_fn: Any,
    fallback_name: str,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Read-only check of a user's daily quota counter without incrementing."""
    reset_seconds, reset_iso, _ = get_midnight_reset_info()

    if not enabled or _is_admin_user(user):
        return DailyQuotaResult(
            allowed=True,
            used=0,
            limit=limit,
            remaining=limit,
            reset_seconds=reset_seconds,
            reset_time_iso=reset_iso,
            is_exempt=True,
        )

    user_id = str(user.get("_id") or user.get("id"))
    today = get_today_utc()

    collection = _resolve_quota_collection(getter_fn, fallback_name, db_collection)
    if collection is None:
        return DailyQuotaResult(
            allowed=True,
            used=0,
            limit=limit,
            remaining=limit,
            reset_seconds=reset_seconds,
            reset_time_iso=reset_iso,
        )

    existing = await collection.find_one({"user_id": user_id, "date": today})
    used = int(existing.get(count_field, 0)) if existing else 0
    remaining = max(0, limit - used)

    return DailyQuotaResult(
        allowed=used < limit,
        used=used,
        limit=limit,
        remaining=remaining,
        reset_seconds=reset_seconds,
        reset_time_iso=reset_iso,
    )


async def consume_daily_query_quota(
    user: dict,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Atomically check and consume 1 query from the user's shared daily pool."""
    return await _consume_daily_counter(
        user,
        limit=getattr(settings, "DAILY_QUERY_LIMIT", 50),
        enabled=getattr(settings, "DAILY_QUERY_LIMIT_ENABLED", True),
        count_field="query_count",
        getter_fn=lambda: get_daily_usage_collection(),
        fallback_name="daily_usage",
        amount=1,
        db_collection=db_collection,
    )


async def get_daily_quota_status(
    user: dict,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Read-only check of the user's daily query quota without incrementing."""
    return await _get_daily_counter_status(
        user,
        limit=getattr(settings, "DAILY_QUERY_LIMIT", 50),
        enabled=getattr(settings, "DAILY_QUERY_LIMIT_ENABLED", True),
        count_field="query_count",
        getter_fn=lambda: get_daily_usage_collection(),
        fallback_name="daily_usage",
        db_collection=db_collection,
    )


async def consume_daily_file_quota(
    user: dict,
    amount: int = 1,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Atomically check and consume `amount` uploads from the user's daily file pool."""
    return await _consume_daily_counter(
        user,
        limit=getattr(settings, "DAILY_FILE_UPLOAD_LIMIT", 10),
        enabled=getattr(settings, "DAILY_FILE_UPLOAD_LIMIT_ENABLED", True),
        count_field="file_count",
        getter_fn=lambda: get_daily_file_usage_collection(),
        fallback_name="daily_file_usage",
        amount=amount,
        db_collection=db_collection,
    )


async def refund_daily_file_quota(
    user_or_id: dict | str,
    amount: int = 1,
    db_collection: Optional[Any] = None,
) -> None:
    """Best-effort rollback of reserved daily file upload slots when storage fails."""
    if amount <= 0:
        return
    user = await _resolve_quota_user(user_or_id)
    if not getattr(settings, "DAILY_FILE_UPLOAD_LIMIT_ENABLED", True) or _is_admin_user(user):
        return
    collection = _resolve_quota_collection(
        lambda: get_daily_file_usage_collection(),
        "daily_file_usage",
        db_collection,
    )
    if collection is None:
        return
    user_id = str(user.get("_id") or user.get("id"))
    today = get_today_utc()
    try:
        await collection.update_one(
            {"user_id": user_id, "date": today, "file_count": {"$gte": amount}},
            {"$inc": {"file_count": -amount}},
        )
    except Exception:
        logger.warning("Failed to roll back daily file quota for user %s", user_id)


async def get_daily_file_quota_status(
    user_or_id: dict | str,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Read-only check of the user's daily file upload quota without incrementing."""
    user = await _resolve_quota_user(user_or_id)
    return await _get_daily_counter_status(
        user,
        limit=getattr(settings, "DAILY_FILE_UPLOAD_LIMIT", 10),
        enabled=getattr(settings, "DAILY_FILE_UPLOAD_LIMIT_ENABLED", True),
        count_field="file_count",
        getter_fn=lambda: get_daily_file_usage_collection(),
        fallback_name="daily_file_usage",
        db_collection=db_collection,
    )


def attach_daily_file_quota_headers(
    response: Optional[Response],
    result: DailyQuotaResult,
) -> None:
    """Attach X-Daily-File-* headers to an HTTP response."""
    if response is not None:
        response.headers["X-Daily-File-Limit"] = str(result.limit)
        response.headers["X-Daily-File-Remaining"] = str(result.remaining)
        response.headers["X-Daily-File-Reset"] = result.reset_time_iso


async def enforce_daily_file_quota(
    user_or_id: dict | str,
    amount: int = 1,
    response: Optional[Response] = None,
) -> DailyQuotaResult:
    """Enforce and consume `amount` uploads from the user's daily file upload quota."""
    user = await _resolve_quota_user(user_or_id)
    result = await consume_daily_file_quota(user, amount=amount)
    attach_daily_file_quota_headers(response, result)

    if not result.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Your quota has been finished.",
            headers={
                "Retry-After": str(result.reset_seconds),
                "X-Daily-File-Limit": str(result.limit),
                "X-Daily-File-Remaining": str(result.remaining),
                "X-Daily-File-Reset": result.reset_time_iso,
            },
        )

    return result


async def enforce_daily_web_search_quota(
    user_or_id: dict | str,
    amount: int = 1,
) -> DailyQuotaResult:
    """Atomically check and consume `amount` searches from the user's daily web search pool."""
    user = await _resolve_quota_user(user_or_id)
    result = await _consume_daily_counter(
        user,
        limit=getattr(settings, "DAILY_WEB_SEARCH_LIMIT", 10),
        enabled=getattr(settings, "DAILY_WEB_SEARCH_LIMIT_ENABLED", True),
        count_field="search_count",
        getter_fn=lambda: get_daily_web_search_usage_collection(),
        fallback_name="daily_web_search_usage",
        amount=amount,
    )
    if not result.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily web search limit of {result.limit} reached. "
                f"Your quota resets at midnight UTC ({result.reset_time_iso})."
            ),
            headers={"Retry-After": str(result.reset_seconds)},
        )
    return result


async def refund_daily_web_search_quota(
    user_or_id: dict | str,
    amount: int = 1,
) -> None:
    """Best-effort rollback of reserved daily web search slots when providers fail."""
    if amount <= 0:
        return
    user = await _resolve_quota_user(user_or_id)
    if not getattr(settings, "DAILY_WEB_SEARCH_LIMIT_ENABLED", True) or _is_admin_user(user):
        return
    collection = _resolve_quota_collection(
        lambda: get_daily_web_search_usage_collection(),
        "daily_web_search_usage",
        None,
    )
    if collection is None:
        return
    user_id = str(user.get("_id") or user.get("id"))
    today = get_today_utc()
    try:
        await collection.update_one(
            {"user_id": user_id, "date": today, "search_count": {"$gte": amount}},
            {"$inc": {"search_count": -amount}},
        )
    except Exception:
        logger.warning("Failed to roll back daily web search quota for user %s", user_id)


async def get_daily_web_search_quota_status(
    user_or_id: dict | str,
    db_collection: Optional[Any] = None,
) -> DailyQuotaResult:
    """Read-only check of the user's daily web search quota without incrementing."""
    user = await _resolve_quota_user(user_or_id)
    return await _get_daily_counter_status(
        user,
        limit=getattr(settings, "DAILY_WEB_SEARCH_LIMIT", 10),
        enabled=getattr(settings, "DAILY_WEB_SEARCH_LIMIT_ENABLED", True),
        count_field="search_count",
        getter_fn=lambda: get_daily_web_search_usage_collection(),
        fallback_name="daily_web_search_usage",
        db_collection=db_collection,
    )


async def _resolve_quota_user(user_or_id: dict | str) -> dict:
    """Resolve user metadata (including admin role flags) from a user dict or user ID."""
    if isinstance(user_or_id, dict):
        return user_or_id

    user_id = str(user_or_id or "").strip()
    user_doc: dict[str, Any] = {"_id": user_id}
    if user_id and ObjectId.is_valid(user_id):
        try:
            users = get_users_collection()
            found = await users.find_one(
                {"_id": ObjectId(user_id)},
                {"is_admin": 1, "roles": 1},
            )
            if found:
                user_doc = found
        except Exception:
            pass
    return user_doc


async def enforce_daily_quota(
    user_or_id: dict | str,
    response: Optional[Response] = None,
) -> DailyQuotaResult:
    """Enforce and consume 1 query from the user's shared daily pool."""
    user = await _resolve_quota_user(user_or_id)
    result = await consume_daily_query_quota(user)

    if response is not None:
        response.headers["X-Daily-Query-Limit"] = str(result.limit)
        response.headers["X-Daily-Query-Remaining"] = str(result.remaining)
        response.headers["X-Daily-Query-Reset"] = result.reset_time_iso

    if not result.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily limit of {result.limit} queries reached. Your quota resets at midnight UTC ({result.reset_time_iso}).",
            headers={
                "Retry-After": str(result.reset_seconds),
                "X-Daily-Query-Limit": str(result.limit),
                "X-Daily-Query-Remaining": "0",
                "X-Daily-Query-Reset": result.reset_time_iso,
            },
        )

    return result


async def check_daily_quota(
    response: Response,
    current_user: dict = Depends(get_current_user),
) -> DailyQuotaResult:
    """
    FastAPI dependency that enforces the 50 queries/day shared pool.
    Attaches X-Daily-Query-* headers to every response.
    Raises HTTP 429 if the user's daily quota is exhausted.
    """
    return await enforce_daily_quota(current_user, response=response)
