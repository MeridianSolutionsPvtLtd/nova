"""Guided Microsoft authorization for the Microsoft support MCP server.

The Nova UI shows a "Microsoft API authorization" panel after an MCP
connection is saved. This module relays that panel to the MCP server's own
administrator setup routes (``/admin/microsoft/*``) so that:

* the separate administrator setup token stays on the backend and is never
  sent to a browser;
* only the Nova user who owns the MCP connection, and who is a platform
  administrator, can start Microsoft consent;
* the browser only ever receives a login.microsoftonline.com authorization
  address, a short-lived flow id and consent flags - never Microsoft tokens.

Configuration (both required to enable it):

* ``MICROSOFT_MCP_SETUP_URL``   - https origin of the Microsoft support MCP server
* ``MICROSOFT_MCP_SETUP_TOKEN`` - its ``admin_setup_token`` (at least 32 characters)

Connections whose endpoint is on a different origin report ``supported: false``
and the panel stays hidden.

Flow tracking is process-local, like live traces (one backend replica). A
flow is "connected" when the MCP server reports consent for the resource and
either consent was missing when the flow started, or the server's per-resource
``completed_at`` changed after the flow started (when the server reports it).
"""

from __future__ import annotations

import os
import secrets
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional
from urllib.parse import urlsplit

import httpx

RESOURCES = ("graph", "partner")
FLOW_TTL_SECONDS = 600
MAX_FLOWS = 64
AUTHORIZATION_HOST = "login.microsoftonline.com"
ADMIN_ROLES = {"platform_admin", "capability_admin"}


class MicrosoftSetupError(Exception):
    """A failure the API can show to the user (no upstream detail leaked)."""

    def __init__(self, message: str, *, status_code: int = 400, code: str = "microsoft_setup_error"):
        super().__init__(message)
        self.status_code = status_code
        self.code = code


@dataclass
class SetupConfig:
    url: str = ""
    token: str = ""

    @classmethod
    def from_env(cls) -> "SetupConfig":
        return cls(
            url=os.getenv("MICROSOFT_MCP_SETUP_URL", "").strip(),
            token=os.getenv("MICROSOFT_MCP_SETUP_TOKEN", "").strip(),
        )

    @property
    def origin(self) -> Optional[str]:
        return origin_of(self.url)

    @property
    def enabled(self) -> bool:
        return bool(self.origin) and len(self.token) >= 32


def origin_of(url: str) -> Optional[str]:
    """Return ``https://host[:port]`` for an https URL, otherwise None."""
    try:
        parts = urlsplit(str(url or "").strip())
    except ValueError:
        return None
    if parts.scheme.lower() != "https" or not parts.hostname:
        return None
    host = parts.hostname.lower()
    port = f":{parts.port}" if parts.port and parts.port != 443 else ""
    return f"https://{host}{port}"


def is_platform_admin(user: dict) -> bool:
    roles = user.get("roles") or []
    if isinstance(roles, str):
        roles = [roles]
    normalized = {str(role).strip().lower() for role in roles if str(role).strip()}
    return bool(user.get("is_admin")) or bool(normalized & ADMIN_ROLES)


@dataclass
class _Flow:
    user_id: str
    connection_id: str
    version: str
    resource: str
    expires_at: float
    had_consent: bool
    completed_at_before: Any = None


@dataclass
class MicrosoftSetupService:
    config_factory: Callable[[], SetupConfig] = SetupConfig.from_env
    transport: Optional[httpx.AsyncBaseTransport] = None
    clock: Callable[[], float] = time.time
    _flows: dict[str, _Flow] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    # ── metadata ──────────────────────────────────────────────────────────
    def metadata(self, *, connection_endpoint: Optional[str], user: dict) -> dict:
        config = self.config_factory()
        supported = bool(config.origin) and origin_of(connection_endpoint or "") == config.origin
        return {
            "supported": supported,
            "enabled": supported and config.enabled,
            "can_authorize": supported and config.enabled and is_platform_admin(user),
            "resources": list(RESOURCES) if supported else [],
        }

    def _require_ready(self, *, connection_endpoint: Optional[str], user: dict) -> SetupConfig:
        meta = self.metadata(connection_endpoint=connection_endpoint, user=user)
        if not meta["supported"]:
            raise MicrosoftSetupError("Microsoft setup is not available for this connection", status_code=404, code="not_supported")
        if not meta["enabled"]:
            raise MicrosoftSetupError("Microsoft setup is disabled on this deployment", status_code=409, code="setup_disabled")
        if not meta["can_authorize"]:
            raise MicrosoftSetupError("A Nova platform administrator who owns this connection must authorize Microsoft", status_code=403, code="admin_required")
        return self.config_factory()

    # ── upstream calls ────────────────────────────────────────────────────
    async def _call(self, config: SetupConfig, method: str, path: str, body: Optional[dict] = None) -> dict:
        headers = {"Authorization": f"Bearer {config.token}", "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(
                base_url=config.origin, timeout=15.0, follow_redirects=False, transport=self.transport
            ) as client:
                response = await client.request(method, path, json=body, headers=headers)
        except httpx.HTTPError as exc:
            raise MicrosoftSetupError("Microsoft MCP server is unreachable", status_code=502, code="upstream_unreachable") from exc
        if response.status_code == 401:
            raise MicrosoftSetupError("Microsoft MCP setup token was rejected; check deployment configuration", status_code=502, code="upstream_unauthorized")
        if response.status_code >= 400:
            raise MicrosoftSetupError("Microsoft MCP server could not complete the request", status_code=502, code="upstream_error")
        try:
            data = response.json()
        except ValueError as exc:
            raise MicrosoftSetupError("Microsoft MCP server returned an invalid response", status_code=502, code="upstream_invalid") from exc
        if not isinstance(data, dict):
            raise MicrosoftSetupError("Microsoft MCP server returned an invalid response", status_code=502, code="upstream_invalid")
        return data

    async def _resources(self, config: SetupConfig) -> dict[str, dict]:
        data = await self._call(config, "GET", "/admin/microsoft/connection")
        raw = data.get("resources") if isinstance(data.get("resources"), dict) else {}
        out: dict[str, dict] = {}
        for resource in RESOURCES:
            item = raw.get(resource) if isinstance(raw.get(resource), dict) else {}
            entry = {"consent_completed": bool(item.get("consent_completed")), "live_access_verified": False}
            if item.get("completed_at") is not None:
                entry["completed_at"] = item.get("completed_at")
            out[resource] = entry
        return out

    # ── start / status ────────────────────────────────────────────────────
    async def start(self, *, user: dict, connection_id: str, version: str,
                    connection_endpoint: Optional[str], resource: str) -> dict:
        config = self._require_ready(connection_endpoint=connection_endpoint, user=user)
        if resource not in RESOURCES:
            raise MicrosoftSetupError("Choose graph or partner", status_code=422, code="invalid_resource")

        before = (await self._resources(config)).get(resource, {})
        data = await self._call(config, "POST", f"/admin/microsoft/connect/{resource}", {"connection_id": connection_id})
        url = str(data.get("authorization_url") or "")
        parts = urlsplit(url)
        if parts.scheme != "https" or (parts.hostname or "").lower() != AUTHORIZATION_HOST:
            raise MicrosoftSetupError("Microsoft MCP server returned an unexpected authorization address", status_code=502, code="upstream_invalid")
        expires_in = int(data.get("expires_in") or FLOW_TTL_SECONDS)
        expires_in = max(60, min(expires_in, FLOW_TTL_SECONDS))

        flow_id = f"msflow_{secrets.token_urlsafe(18)}"
        now = self.clock()
        with self._lock:
            self._flows = {k: v for k, v in self._flows.items() if v.expires_at > now}
            if len(self._flows) >= MAX_FLOWS:
                raise MicrosoftSetupError("Too many pending Microsoft authorizations; try again shortly", status_code=429, code="too_many_flows")
            self._flows[flow_id] = _Flow(
                user_id=str(user["_id"]), connection_id=connection_id, version=version, resource=resource,
                expires_at=now + expires_in, had_consent=bool(before.get("consent_completed")),
                completed_at_before=before.get("completed_at"),
            )
        return {"flow_id": flow_id, "authorization_url": url, "expires_in": expires_in, "resource": resource}

    async def status(self, *, user: dict, connection_id: str, version: str,
                     connection_endpoint: Optional[str], flow_id: Optional[str] = None) -> dict:
        config = self._require_ready(connection_endpoint=connection_endpoint, user=user)
        resources = await self._resources(config)
        public = {name: {k: v for k, v in item.items() if k != "completed_at"} for name, item in resources.items()}
        if not flow_id:
            return {"resources": public}

        now = self.clock()
        with self._lock:
            flow = self._flows.get(flow_id)
        if (not flow or flow.user_id != str(user["_id"]) or flow.connection_id != connection_id
                or flow.version != version):
            raise MicrosoftSetupError("Authorization flow was not found", status_code=404, code="flow_not_found")
        current = resources.get(flow.resource, {})
        consent = bool(current.get("consent_completed"))
        changed = current.get("completed_at") is not None and current.get("completed_at") != flow.completed_at_before
        if consent and (not flow.had_consent or changed):
            with self._lock:
                self._flows.pop(flow_id, None)
            return {"flow_status": "connected", "resource": flow.resource, "resources": public}
        if flow.expires_at <= now:
            with self._lock:
                self._flows.pop(flow_id, None)
            return {"flow_status": "expired", "resource": flow.resource, "resources": public}
        return {"flow_status": "pending", "resource": flow.resource, "resources": public}


microsoft_setup_service = MicrosoftSetupService()
