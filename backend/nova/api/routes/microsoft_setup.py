"""Guided Microsoft setup routes used by the MCP connection panel.

GET  /api/mcp/connections/{id}/{version}/microsoft-setup         -> metadata
POST /api/mcp/connections/{id}/{version}/microsoft-setup/start   -> {resource}
POST /api/mcp/connections/{id}/{version}/microsoft-setup/status  -> {flow_id?}

All routes require the caller to own the MCP connection. See
core/tooling/microsoft_setup.py for the security model.
"""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from nova.tools.mcp.microsoft_setup import MicrosoftSetupError, microsoft_setup_service
from nova.auth.dependencies import get_current_user

router = APIRouter(prefix="/api/mcp", tags=["MCP Microsoft setup"])

_NO_STORE = {"Cache-Control": "no-store"}


class StartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    resource: Literal["graph", "partner"]


class StatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    flow_id: Optional[str] = Field(default=None, min_length=8, max_length=80)


async def owned_connection_endpoint(connection_id: str, version: str, user: dict) -> Optional[str]:
    """Return the owned MCP connection's resolved endpoint (404 when not owned)."""
    from nova.tools.catalog.capability_catalog import (
        CapabilityCatalog,
        CapabilityCatalogUnavailable,
        CapabilityNotFound,
    )
    from nova.tools.mcp.external import resolve_config_endpoint
    from nova.tools.schemas import CapabilityKind

    try:
        record = await CapabilityCatalog.get_owned(
            CapabilityKind.MCP_SERVER, connection_id, version, str(user["_id"])
        )
    except CapabilityNotFound as exc:
        raise HTTPException(status_code=404, detail="MCP connection was not found") from exc
    except CapabilityCatalogUnavailable as exc:
        raise HTTPException(status_code=503, detail="MCP connection store is unavailable") from exc
    endpoint_ref = ((record.get("spec") or {}).get("endpoint_ref")) or ""
    try:
        return resolve_config_endpoint(endpoint_ref) if endpoint_ref else None
    except ValueError:
        return None


def _error(exc: MicrosoftSetupError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": str(exc)})


def _validate_ids(connection_id: str, version: str) -> None:
    if not (0 < len(connection_id) <= 160 and 0 < len(version) <= 40):
        raise HTTPException(status_code=422, detail="Invalid MCP connection reference")


@router.get("/connections/{connection_id}/{version}/microsoft-setup")
async def microsoft_setup_metadata(connection_id: str, version: str, user: dict = Depends(get_current_user)):
    _validate_ids(connection_id, version)
    endpoint = await owned_connection_endpoint(connection_id, version, user)
    return JSONResponse(microsoft_setup_service.metadata(connection_endpoint=endpoint, user=user), headers=_NO_STORE)


@router.post("/connections/{connection_id}/{version}/microsoft-setup/start")
async def microsoft_setup_start(connection_id: str, version: str, body: StartRequest,
                                user: dict = Depends(get_current_user)):
    _validate_ids(connection_id, version)
    endpoint = await owned_connection_endpoint(connection_id, version, user)
    try:
        result = await microsoft_setup_service.start(
            user=user, connection_id=connection_id, version=version,
            connection_endpoint=endpoint, resource=body.resource,
        )
    except MicrosoftSetupError as exc:
        raise _error(exc) from exc
    return JSONResponse(result, headers=_NO_STORE)


@router.post("/connections/{connection_id}/{version}/microsoft-setup/status")
async def microsoft_setup_status(connection_id: str, version: str, body: StatusRequest,
                                 user: dict = Depends(get_current_user)):
    _validate_ids(connection_id, version)
    endpoint = await owned_connection_endpoint(connection_id, version, user)
    try:
        result = await microsoft_setup_service.status(
            user=user, connection_id=connection_id, version=version,
            connection_endpoint=endpoint, flow_id=body.flow_id,
        )
    except MicrosoftSetupError as exc:
        raise _error(exc) from exc
    return JSONResponse(result, headers=_NO_STORE)
