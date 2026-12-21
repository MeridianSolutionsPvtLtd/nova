"""Public OAuth URLs remain consistent behind an HTTP reverse proxy."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from nova.settings import settings, validate_public_base_url
from nova.api.routes import mcp as routes


@pytest.mark.parametrize("value", [
    "http://public.example", "https://user:password@example.com",
    "https://example.com/chat", "https://example.com?x=1",
    "https://example.com#x", "https://example.com:invalid",
    "https://example.com\\evil", "https://exam\nple.com",
])
def test_invalid_origin(value):
    with pytest.raises(ValueError):
        validate_public_base_url(value)


@pytest.mark.parametrize("origin", ["", "https://nova.example", "http://localhost:5000"])
def test_metadata_and_start_use_identical_urls(monkeypatch, origin):
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", origin)
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"_id": "test-user"}
    captured = {}

    async def fake_start(**kwargs):
        captured.update(kwargs)
        return {"authorization_url": "https://provider.example/authorize"}

    monkeypatch.setattr(routes.McpOAuthService, "start", fake_start)
    with TestClient(app, base_url="http://internal:5000") as client:
        metadata = client.get("/api/mcp/oauth/client-metadata").json()
        response = client.post("/api/mcp/oauth/start", json={
            "name": "Test", "endpoint": "https://provider.example/mcp", "scopes": []
        })
    assert response.status_code == 200
    base = origin or "http://internal:5000"
    assert metadata["redirect_uris"] == [base + "/api/mcp/oauth/callback"]
    assert metadata["client_id"] == base + "/api/mcp/oauth/client-metadata"
    assert metadata["client_uri"] == base
    assert captured["callback_url"] == metadata["redirect_uris"][0]
    assert captured["client_metadata_url"] == metadata["client_id"]


def test_origin_normalization():
    assert validate_public_base_url(" https://nova.example/ ") == "https://nova.example"
