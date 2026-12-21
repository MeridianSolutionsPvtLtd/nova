"""Per-user CRM schema discovery with a Mongo-backed TTL cache.

Every tenant's CRM has different custom fields and picklists, so field maps
are discovered at connection time and refreshed on a slow interval — never
inferred by the model at inference time.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any

from nova.tools.connectors.crm.connectors import get_provider
from nova.storage.mongo import get_db
from nova.observability.logger import get_logger

logger = get_logger(__name__)

_COLLECTION = "crm_schema_cache"


def _ttl_seconds() -> int:
    return int(os.getenv("CRM_SCHEMA_CACHE_TTL_SECONDS", str(6 * 3600)))


def _collection():
    db = get_db()
    if db is None:
        raise RuntimeError("Schema cache store is unavailable")
    return db[_COLLECTION]


async def describe_object(
    user_id: str, provider_id: str, object_type: str, access_token: str
) -> dict[str, Any]:
    """Return the cached field map for one object type, refreshing when stale."""
    key = {"user_id": user_id, "provider": provider_id, "object_type": object_type}
    cached = await _collection().find_one(key)
    now = datetime.now(timezone.utc)
    if cached is not None:
        refreshed_at = cached.get("refreshed_at")
        if refreshed_at and refreshed_at.replace(tzinfo=timezone.utc) + timedelta(
            seconds=_ttl_seconds()
        ) > now:
            return {"object_type": object_type, "properties": cached.get("properties") or []}

    provider = get_provider(provider_id)
    properties = await provider.fetch_properties(access_token, object_type)
    await _collection().update_one(
        key,
        {"$set": {**key, "properties": properties, "refreshed_at": now}},
        upsert=True,
    )
    logger.info(
        f"Schema cache refreshed for user {user_id}: {provider_id}/{object_type} "
        f"({len(properties)} properties)"
    )
    return {"object_type": object_type, "properties": properties}


async def invalidate(user_id: str, provider_id: str) -> None:
    """Drop cached schemas, e.g. when the user disconnects the provider."""
    await _collection().delete_many({"user_id": user_id, "provider": provider_id})