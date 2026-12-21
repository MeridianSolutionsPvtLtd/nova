"""
routers/connections.py
Per-user OAuth connections to external providers (CRMs first).
"""
from urllib.parse import urlencode
import os

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field

from nova.api.routes.auth import get_current_user
from nova.tools.connectors.crm import schema_discovery
from nova.auth.oauth_connections import (
    OAuthConnectionError,
    delete_connection,
    exchange_authorization_code,
    list_connections,
)
from nova.observability.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/api/connections", tags=["Connections"])

_SUPPORTED_PROVIDERS = {"hubspot"}


class CodeExchangeRequest(BaseModel):
    code: str = Field(min_length=1)
    redirect_uri: str = Field(min_length=1, max_length=2048)


def _require_supported(provider: str) -> str:
    normalized = (provider or "").strip().lower()
    if normalized not in _SUPPORTED_PROVIDERS:
        raise HTTPException(status_code=404, detail="Provider is not supported")
    return normalized


@router.get("")
async def get_connections(current_user: dict = Depends(get_current_user)):
    """List the current user's provider connections (tokens are never returned)."""
    try:
        connections = await list_connections(user_id=str(current_user["_id"]))
        return {"connections": connections, "status": "success"}
    except OAuthConnectionError as e:
        logger.warning(f"Failed to list connections: {str(e)}")
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/{provider}/authorize-url")
async def get_authorize_url(provider: str, redirect_uri: str, current_user: dict = Depends(get_current_user)):
    """Build the provider consent URL the frontend should redirect the user to."""
    normalized = _require_supported(provider)
    prefix = normalized.upper()
    authorize_url = os.getenv(f"{prefix}_OAUTH_AUTHORIZE_URL", "")
    client_id = os.getenv(f"{prefix}_OAUTH_CLIENT_ID", "")
    scopes = os.getenv(f"{prefix}_OAUTH_SCOPES", "")
    if not authorize_url or not client_id:
        raise HTTPException(status_code=503, detail="Provider OAuth client is not configured")
    query = urlencode(
        {"client_id": client_id, "redirect_uri": redirect_uri, "scope": scopes, "response_type": "code"}
    )
    return {"authorize_url": f"{authorize_url}?{query}", "status": "success"}


@router.post("/{provider}/exchange")
async def exchange_code(
    provider: str, data: CodeExchangeRequest, current_user: dict = Depends(get_current_user)
):
    """Complete the OAuth flow by exchanging the authorization code for tokens."""
    normalized = _require_supported(provider)
    user_id = str(current_user["_id"])
    logger.info(f"Exchanging authorization code for user {user_id}: {normalized}")
    try:
        result = await exchange_authorization_code(
            user_id=user_id, provider=normalized, code=data.code, redirect_uri=data.redirect_uri
        )
        return {"result": result, "status": "success"}
    except OAuthConnectionError as e:
        logger.warning(f"Code exchange failed for {normalized}: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Code exchange failed for {normalized}: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(status_code=500, detail="Failed to complete the connection")


@router.delete("/{provider}")
async def remove_connection(provider: str, current_user: dict = Depends(get_current_user)):
    """Disconnect a provider and drop its cached schemas."""
    normalized = _require_supported(provider)
    user_id = str(current_user["_id"])
    logger.info(f"Deleting connection {normalized} for user {user_id}")
    try:
        result = await delete_connection(user_id=user_id, provider=normalized)
        await schema_discovery.invalidate(user_id=user_id, provider_id=normalized)
        return {"result": result, "status": "success"}
    except ValueError as e:
        logger.warning(f"Failed to delete connection {normalized}: {str(e)}")
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Failed to delete connection {normalized}: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(status_code=500, detail="Failed to delete connection")