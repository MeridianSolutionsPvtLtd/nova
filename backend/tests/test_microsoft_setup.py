"""Guided Microsoft setup relay: access rules, upstream calls and flow tracking."""

import asyncio
import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from nova.tools.mcp import microsoft_setup as ms
from nova.tools.mcp.microsoft_setup import MicrosoftSetupError, MicrosoftSetupService, SetupConfig

MCP = "https://ms-mcp.example.com"
TOKEN = "t" * 40
ADMIN = {"_id": "user_admin", "is_admin": True}
MEMBER = {"_id": "user_member", "roles": ["member"]}
AUTH_URL = "https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize?state=x"


class FakeMcp:
    """Stands in for the Microsoft support MCP server's /admin/microsoft routes."""

    def __init__(self):
        self.consent = {"graph": False, "partner": False}
        self.completed_at = {"graph": None, "partner": None}
        self.calls = []
        self.auth_url = AUTH_URL

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path, request.headers.get("authorization"),
                           json.loads(request.content or b"null")))
        if request.headers.get("authorization") != f"Bearer {TOKEN}":
            return httpx.Response(401, json={"error": "unauthorized"})
        if request.method == "GET" and request.url.path == "/admin/microsoft/connection":
            return httpx.Response(200, json={"enabled": True, "resources": {
                r: {"consent_completed": self.consent[r], "live_access_verified": False,
                    **({"completed_at": self.completed_at[r]} if self.completed_at[r] else {})}
                for r in ("graph", "partner")}})
        if request.method == "POST" and request.url.path.startswith("/admin/microsoft/connect/"):
            return httpx.Response(200, json={"authorization_url": self.auth_url, "expires_in": 600})
        return httpx.Response(404, json={"error": "not_found"})


@pytest.fixture
def setup():
    fake = FakeMcp()
    now = [1000.0]
    service = MicrosoftSetupService(
        config_factory=lambda: SetupConfig(url=MCP + "/mcp", token=TOKEN),
        transport=httpx.MockTransport(fake.handler),
        clock=lambda: now[0],
    )
    return service, fake, now


def run(coro):
    return asyncio.run(coro)


def test_metadata_only_supports_the_configured_server(setup):
    service, _, _ = setup
    assert service.metadata(connection_endpoint=MCP + "/mcp", user=ADMIN) == {
        "supported": True, "enabled": True, "can_authorize": True, "resources": ["graph", "partner"]}
    assert service.metadata(connection_endpoint="https://other.example.com/mcp", user=ADMIN)["supported"] is False
    assert service.metadata(connection_endpoint=None, user=ADMIN)["supported"] is False
    assert service.metadata(connection_endpoint="http://ms-mcp.example.com/mcp", user=ADMIN)["supported"] is False
    assert service.metadata(connection_endpoint=MCP + "/mcp", user=MEMBER)["can_authorize"] is False


def test_metadata_disabled_without_a_strong_token():
    service = MicrosoftSetupService(config_factory=lambda: SetupConfig(url=MCP, token="short"))
    meta = service.metadata(connection_endpoint=MCP + "/mcp", user=ADMIN)
    assert meta["supported"] is True and meta["enabled"] is False and meta["can_authorize"] is False
    unconfigured = MicrosoftSetupService(config_factory=lambda: SetupConfig())
    assert unconfigured.metadata(connection_endpoint=MCP, user=ADMIN)["supported"] is False


def test_start_and_complete_first_consent(setup):
    service, fake, _ = setup
    started = run(service.start(user=ADMIN, connection_id="conn1", version="1.0.0",
                                connection_endpoint=MCP + "/mcp", resource="graph"))
    assert started["authorization_url"] == AUTH_URL and started["flow_id"].startswith("msflow_")
    assert started["expires_in"] == 600
    assert ("POST", "/admin/microsoft/connect/graph", f"Bearer {TOKEN}", {"connection_id": "conn1"}) in fake.calls
    assert TOKEN not in json.dumps(started)

    kwargs = dict(user=ADMIN, connection_id="conn1", version="1.0.0", connection_endpoint=MCP + "/mcp")
    assert run(service.status(**kwargs, flow_id=started["flow_id"]))["flow_status"] == "pending"
    fake.consent["graph"] = True
    done = run(service.status(**kwargs, flow_id=started["flow_id"]))
    assert done["flow_status"] == "connected"
    assert done["resources"]["graph"] == {"consent_completed": True, "live_access_verified": False}


def test_reconnect_completes_when_server_reports_a_new_completion_time(setup):
    service, fake, _ = setup
    fake.consent["graph"] = True
    fake.completed_at["graph"] = "2026-12-01T10:00:00Z"
    kwargs = dict(user=ADMIN, connection_id="conn1", version="1.0.0", connection_endpoint=MCP + "/mcp")
    started = run(service.start(**kwargs, resource="graph"))
    assert run(service.status(**kwargs, flow_id=started["flow_id"]))["flow_status"] == "pending"
    fake.completed_at["graph"] = "2026-12-17T10:00:00Z"
    assert run(service.status(**kwargs, flow_id=started["flow_id"]))["flow_status"] == "connected"


def test_flow_expires(setup):
    service, _, now = setup
    kwargs = dict(user=ADMIN, connection_id="conn1", version="1.0.0", connection_endpoint=MCP + "/mcp")
    started = run(service.start(**kwargs, resource="partner"))
    now[0] += 601
    assert run(service.status(**kwargs, flow_id=started["flow_id"]))["flow_status"] == "expired"


def test_flow_is_bound_to_user_and_connection(setup):
    service, _, _ = setup
    kwargs = dict(connection_id="conn1", version="1.0.0", connection_endpoint=MCP + "/mcp")
    started = run(service.start(user=ADMIN, **kwargs, resource="graph"))
    other_admin = {"_id": "someone_else", "is_admin": True}
    with pytest.raises(MicrosoftSetupError) as err:
        run(service.status(user=other_admin, **kwargs, flow_id=started["flow_id"]))
    assert err.value.status_code == 404
    with pytest.raises(MicrosoftSetupError):
        run(service.status(user=ADMIN, connection_id="conn2", version="1.0.0",
                           connection_endpoint=MCP + "/mcp", flow_id=started["flow_id"]))


def test_non_admin_and_unsupported_connections_cannot_start(setup):
    service, fake, _ = setup
    with pytest.raises(MicrosoftSetupError) as err:
        run(service.start(user=MEMBER, connection_id="c", version="1", connection_endpoint=MCP, resource="graph"))
    assert err.value.status_code == 403
    with pytest.raises(MicrosoftSetupError) as err:
        run(service.start(user=ADMIN, connection_id="c", version="1",
                          connection_endpoint="https://other.example.com", resource="graph"))
    assert err.value.status_code == 404
    assert fake.calls == []


def test_rejects_unexpected_authorization_address(setup):
    service, fake, _ = setup
    fake.auth_url = "https://evil.example.com/authorize"
    with pytest.raises(MicrosoftSetupError) as err:
        run(service.start(user=ADMIN, connection_id="c", version="1", connection_endpoint=MCP, resource="graph"))
    assert err.value.status_code == 502


def test_upstream_token_rejection_is_reported_without_detail():
    fake = FakeMcp()
    service = MicrosoftSetupService(
        config_factory=lambda: SetupConfig(url=MCP, token="x" * 40),
        transport=httpx.MockTransport(fake.handler),
    )
    with pytest.raises(MicrosoftSetupError) as err:
        run(service.status(user=ADMIN, connection_id="c", version="1", connection_endpoint=MCP))
    assert err.value.status_code == 502 and "x" * 40 not in str(err.value)


# ── HTTP routes ────────────────────────────────────────────────────────────

@pytest.fixture
def client(setup, monkeypatch):
    service, fake, _ = setup
    from nova.auth.dependencies import get_current_user
    from nova.api.routes import microsoft_setup as routes

    monkeypatch.setattr(routes, "microsoft_setup_service", service)
    owned = {("conn1", "1.0.0"): MCP + "/mcp"}

    async def fake_owned(connection_id, version, user):
        if (connection_id, version) not in owned:
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="MCP connection was not found")
        return owned[(connection_id, version)]

    monkeypatch.setattr(routes, "owned_connection_endpoint", fake_owned)
    app = FastAPI()
    app.include_router(routes.router)
    current = {"user": ADMIN}
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    return TestClient(app), fake, current


def test_routes_full_flow(client):
    http, fake, _ = client
    base = "/api/mcp/connections/conn1/1.0.0/microsoft-setup"
    meta = http.get(base)
    assert meta.status_code == 200 and meta.json()["can_authorize"] is True
    assert meta.headers["cache-control"] == "no-store"

    started = http.post(base + "/start", json={"resource": "graph"})
    assert started.status_code == 200
    flow_id = started.json()["flow_id"]
    assert http.post(base + "/status", json={}).json()["resources"]["graph"]["consent_completed"] is False
    fake.consent["graph"] = True
    assert http.post(base + "/status", json={"flow_id": flow_id}).json()["flow_status"] == "connected"


def test_routes_validate_input_and_ownership(client):
    http, _, current = client
    assert http.get("/api/mcp/connections/not-mine/1.0.0/microsoft-setup").status_code == 404
    base = "/api/mcp/connections/conn1/1.0.0/microsoft-setup"
    assert http.post(base + "/start", json={"resource": "exchange"}).status_code == 422
    assert http.post(base + "/start", json={"resource": "graph", "scope": "x"}).status_code == 422
    current["user"] = MEMBER
    denied = http.post(base + "/start", json={"resource": "graph"})
    assert denied.status_code == 403 and denied.json()["detail"]["code"] == "admin_required"
