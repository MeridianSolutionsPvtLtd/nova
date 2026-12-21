"""
OAuth connection service — per-user delegated tokens for external providers.

Each connection document in `oauth_connections`:
    { user_id, provider, access_token: "<encrypted>", refresh_token: "<encrypted>",
      expires_at, scopes, connected_at, updated_at }

Tokens are encrypted with the same Fernet key as user credentials
(CREDENTIAL_ENCRYPTION_KEY) before storage and decrypted only inside this
module. Callers receive a short-lived access token, never the refresh token.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from cryptography.fernet import Fernet, InvalidToken

from nova.settings import settings
from nova.storage.mongo import get_db
from nova.observability.logger import get_logger

logger = get_logger(__name__)

_COLLECTION = "oauth_connections"
_REFRESH_MARGIN = timedelta(minutes=5)
_fernet = None


class OAuthConnectionError(RuntimeError):
    """Raised with a safe message; provider responses stay in logs."""


def _get_fernet() -> Fernet:
    """Get or create the Fernet encryptor (singleton)."""
    global _fernet
    if _fernet is None:
        key = settings.CREDENTIAL_ENCRYPTION_KEY
        if not key:
            logger.critical("CREDENTIAL_ENCRYPTION_KEY is not configured in .env")
            raise ValueError("CREDENTIAL_ENCRYPTION_KEY is not configured")
        # Accept standard Fernet keys and equivalent URL-safe Base64 values
        # whose trailing padding was stripped by a secret manager.
        padded_key = key + ("=" * (-len(key) % 4))
        _fernet = Fernet(padded_key.encode())
    return _fernet


def _encrypt(value: str) -> str:
    return _get_fernet().encrypt(value.encode()).decode()


def _decrypt(token: str) -> str:
    try:
        return _get_fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        logger.error("Failed to decrypt OAuth token — invalid token")
        raise OAuthConnectionError("Stored connection is unreadable; reconnect the provider")


def _collection():
    db = get_db()
    if db is None:
        raise OAuthConnectionError("Connection store is unavailable")
    return db[_COLLECTION]


def _client_config(provider: str) -> dict[str, str]:
    """OAuth client settings come from env by convention: HUBSPOT_OAUTH_*."""
    prefix = provider.strip().upper()
    config = {
        "token_url": os.getenv(f"{prefix}_OAUTH_TOKEN_URL", ""),
        "client_id": os.getenv(f"{prefix}_OAUTH_CLIENT_ID", ""),
        "client_secret": os.getenv(f"{prefix}_OAUTH_CLIENT_SECRET", ""),
    }
    if not all(config.values()):
        logger.error(f"OAuth client configuration incomplete for provider {provider}")
        raise OAuthConnectionError("Provider OAuth client is not configured")
    return config


async def exchange_authorization_code(
    user_id: str, provider: str, code: str, redirect_uri: str
) -> dict[str, Any]:
    """Exchange an authorization code and persist the resulting connection."""
    config = _client_config(provider)
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
        response = await client.post(
            config["token_url"],
            data={
                "grant_type": "authorization_code",
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "redirect_uri": redirect_uri,
                "code": code,
            },
        )
    if response.status_code >= 400:
        logger.error(
            f"Authorization code exchange failed for {provider}: {response.status_code}"
        )
        raise OAuthConnectionError("Provider rejected the authorization code")
    payload = response.json()
    return await _store_tokens(user_id, provider, payload)


async def _store_tokens(
    user_id: str, provider: str, payload: dict[str, Any]
) -> dict[str, Any]:
    access_token = payload.get("access_token") or ""
    refresh_token = payload.get("refresh_token") or ""
    if not access_token:
        raise OAuthConnectionError("Provider response did not include an access token")
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=int(payload.get("expires_in") or 1800))
    update: dict[str, Any] = {
        "user_id": user_id,
        "provider": provider,
        "access_token": _encrypt(access_token),
        "expires_at": expires_at,
        "scopes": payload.get("scope", "").split() if payload.get("scope") else [],
        "updated_at": now,
    }
    if refresh_token:
        update["refresh_token"] = _encrypt(refresh_token)
    await _collection().update_one(
        {"user_id": user_id, "provider": provider},
        {"$set": update, "$setOnInsert": {"connected_at": now}},
        upsert=True,
    )
    logger.info(f"OAuth connection saved for user {user_id}: {provider}")
    return {"provider": provider, "expires_at": expires_at.isoformat()}


async def _refresh(user_id: str, provider: str, encrypted_refresh: str) -> str:
    config = _client_config(provider)
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
        response = await client.post(
            config["token_url"],
            data={
                "grant_type": "refresh_token",
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "refresh_token": _decrypt(encrypted_refresh),
            },
        )
    if response.status_code >= 400:
        logger.error(f"Token refresh failed for {provider}: {response.status_code}")
        raise OAuthConnectionError("Provider rejected the token refresh; reconnect")
    payload = response.json()
    stored = await _store_tokens(user_id, provider, payload)
    logger.info(f"OAuth token refreshed for user {user_id}: {provider}")
    return payload["access_token"] if payload.get("access_token") else stored  # type: ignore[return-value]


async def get_valid_access_token(user_id: str, provider: str) -> str:
    """Return a decrypted access token, refreshing transparently when near expiry."""
    connection = await _collection().find_one({"user_id": user_id, "provider": provider})
    if connection is None:
        raise OAuthConnectionError("No connection exists for this provider")
    expires_at = connection.get("expires_at")
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at is None or expires_at <= datetime.now(timezone.utc) + _REFRESH_MARGIN:
        encrypted_refresh = connection.get("refresh_token") or ""
        if not encrypted_refresh:
            raise OAuthConnectionError("Connection has expired; reconnect the provider")
        return await _refresh(user_id, provider, encrypted_refresh)
    return _decrypt(connection["access_token"])


async def list_connections(user_id: str) -> list[dict[str, Any]]:
    """List connection metadata for the current user (tokens are not returned)."""
    cursor = _collection().find(
        {"user_id": user_id},
        {"provider": 1, "scopes": 1, "connected_at": 1, "expires_at": 1, "_id": 0},
    )
    return [doc async for doc in cursor]


async def delete_connection(user_id: str, provider: str) -> dict[str, Any]:
    result = await _collection().delete_one({"user_id": user_id, "provider": provider})
    if result.deleted_count == 0:
        raise ValueError("No connection exists for this provider")
    logger.info(f"OAuth connection deleted for user {user_id}: {provider}")
    return {"provider": provider, "deleted": True}