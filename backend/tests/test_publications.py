"""Automated tests for website publication management, ownership, validation, and token hashing."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from bson import ObjectId
from fastapi import HTTPException
from pydantic import ValidationError

from nova.agent_hub.publishing.schemas import (
    AgentPublicationCreateRequest,
    AgentPublicationUpdateRequest,
    normalize_origin,
)
from nova.api.routes.agent_publications import (
    delete_agent_publication,
    get_agent_publication,
    publish_agent_to_website,
    rotate_agent_publication_token,
    update_agent_publication,
)
from nova.agent_hub.publishing import publication_service
from nova.agent_hub.publishing.publication_service import (
    generate_embed_snippets,
    generate_publication_token,
    hash_publication_token,
    mask_publication_token,
)


# ── In-Memory Fake Collection for Publications ───────────────────────────

class FakePublicationsCollection:
    def __init__(self):
        self.docs: dict[str, dict] = {}  # keyed by agent_id

    async def find_one(self, query):
        if "_id" in query:
            for doc in self.docs.values():
                if doc.get("_id") == query["_id"]:
                    return dict(doc)
            return None

        agent_id = query.get("agent_id")
        if agent_id in self.docs:
            doc = self.docs[agent_id]
            # Match owner_id if present
            if "owner_id" in query and doc.get("owner_id") != str(query["owner_id"]):
                return None
            return dict(doc)
        return None

    async def insert_one(self, document):
        doc = dict(document)
        doc["_id"] = ObjectId()
        self.docs[doc["agent_id"]] = doc
        return SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, query, update):
        target = None
        if "_id" in query:
            for doc in self.docs.values():
                if doc.get("_id") == query["_id"]:
                    target = doc
                    break
        elif "agent_id" in query:
            target = self.docs.get(query["agent_id"])

        if not target:
            return SimpleNamespace(matched_count=0, modified_count=0)

        if "$set" in update:
            for k, v in update["$set"].items():
                if "." in k:
                    parts = k.split(".")
                    cur = target
                    for p in parts[:-1]:
                        cur = cur.setdefault(p, {})
                    cur[parts[-1]] = v
                else:
                    target[k] = v

        return SimpleNamespace(matched_count=1, modified_count=1)

    async def find_one_and_update(self, query, update, return_document=None):
        await self.update_one(query, update)
        return await self.find_one(query)

    async def delete_one(self, query):
        if "_id" in query:
            for k, doc in list(self.docs.items()):
                if doc.get("_id") == query["_id"]:
                    del self.docs[k]
                    return SimpleNamespace(deleted_count=1)
        elif "agent_id" in query and query["agent_id"] in self.docs:
            del self.docs[query["agent_id"]]
            return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


class MockRequest:
    def __init__(self, base_url="https://nova.meridian.com"):
        self.base_url = base_url
        self.headers = {}
        self.url = SimpleNamespace(scheme="https")


# ── 1. Origin Normalization & Validation Unit Tests ───────────────────────

def test_origin_normalization_valid():
    assert normalize_origin("https://acme.com") == "https://acme.com"
    assert normalize_origin("https://acme.com/") == "https://acme.com"
    assert normalize_origin("https://Acme.COM") == "https://acme.com"
    assert normalize_origin("http://localhost:5173") == "http://localhost:5173"
    assert normalize_origin("http://127.0.0.1:3000") == "http://127.0.0.1:3000"
    assert normalize_origin("https://portal.acme.com:8443") == "https://portal.acme.com:8443"


def test_origin_normalization_rejects_wildcards():
    with pytest.raises(ValueError, match="Wildcard origins are not supported in the MVP"):
        normalize_origin("https://*.acme.com")

    with pytest.raises(ValueError, match="Wildcard origins are not supported in the MVP"):
        normalize_origin("*.acme.com")

    with pytest.raises(ValueError, match="Wildcard origins are not supported in the MVP"):
        normalize_origin("*")

    with pytest.raises(ValueError, match="Wildcard origins are not supported in the MVP"):
        normalize_origin("*.com")


def test_origin_normalization_rejects_insecure_http_on_public_domains():
    with pytest.raises(ValueError, match="Insecure HTTP origin"):
        normalize_origin("http://insecure.acme.com")


def test_origin_normalization_rejects_whitespace():
    with pytest.raises(ValueError, match="contains invalid whitespace"):
        normalize_origin("https://ac me.com")


def test_origin_normalization_rejects_invalid_port():
    with pytest.raises(ValueError, match="invalid port"):
        normalize_origin("https://acme.com:70000")

    with pytest.raises(ValueError, match="port must be between 1 and 65535"):
        normalize_origin("https://acme.com:0")


def test_origin_normalization_rejects_malformed_hostnames():
    with pytest.raises(ValueError, match="invalid hostname"):
        normalize_origin("https://acme..com")

    with pytest.raises(ValueError, match="invalid hostname"):
        normalize_origin("https://-acme.com")


def test_origin_normalization_rejects_paths():
    with pytest.raises(ValueError, match="must not contain a path"):
        normalize_origin("https://acme.com/widget")

    with pytest.raises(ValueError, match="must not contain a path"):
        normalize_origin("https://acme.com/sub/dir/")


def test_origin_normalization_rejects_query_and_fragments():
    with pytest.raises(ValueError, match="must not contain query parameters"):
        normalize_origin("https://acme.com?token=123")

    with pytest.raises(ValueError, match="must not contain fragments"):
        normalize_origin("https://acme.com#section")


def test_origin_normalization_rejects_credentials():
    with pytest.raises(ValueError, match="must not contain user credentials"):
        normalize_origin("https://admin:secret@acme.com")


def test_origin_normalization_rejects_invalid_scheme():
    with pytest.raises(ValueError, match="only http and https are allowed"):
        normalize_origin("javascript:alert(1)")

    with pytest.raises(ValueError, match="only http and https are allowed"):
        normalize_origin("ftp://files.acme.com")


# ── 2. Model Validation Unit Tests ────────────────────────────────────────

def test_rate_limits_coherence_validation():
    from nova.agent_hub.publishing.schemas import RateLimitsPolicy
    # Valid
    valid = RateLimitsPolicy(requests_per_minute_session=15, requests_per_minute_publication=120)
    assert valid.requests_per_minute_session == 15

    # Invalid: session limit greater than publication limit within permissible field ranges
    with pytest.raises(ValidationError, match="cannot exceed requests_per_minute_publication"):
        RateLimitsPolicy(requests_per_minute_session=50, requests_per_minute_publication=20)


def test_create_request_validates_color():
    req = AgentPublicationCreateRequest(primary_color="#7C3AED")
    assert req.primary_color == "#7C3AED"

    with pytest.raises(ValidationError):
        AgentPublicationCreateRequest(primary_color="invalid-color")

    with pytest.raises(ValidationError):
        AgentPublicationCreateRequest(primary_color="#12345")


def test_create_request_rejects_public_tools():
    with pytest.raises(ValidationError, match="Public tools cannot be enabled"):
        AgentPublicationCreateRequest(allowed_tools=["web_search"])


def test_update_request_rejects_public_tools():
    with pytest.raises(ValidationError, match="Public tools cannot be enabled"):
        AgentPublicationUpdateRequest(allowed_tools=["send_email"])


# ── 3. Token Generation & Hashing Unit Tests ──────────────────────────────

def test_token_generation_entropy_and_prefix():
    token = generate_publication_token()
    assert token.startswith("pub_live_")
    assert len(token) >= 48
    # Second call produces different token
    assert token != generate_publication_token()


def test_token_hashing_sha256():
    token = "pub_live_testtoken1234567890abcdef"
    token_hash = hash_publication_token(token)
    assert len(token_hash) == 64
    assert int(token_hash, 16) > 0
    # Deterministic
    assert hash_publication_token(token) == token_hash


def test_token_masking():
    token = "pub_live_7a8f90c1e4d284b80f12d8a9e73c0915ab9c34"
    masked = mask_publication_token(token)
    assert masked.startswith("pub_live_7a8")
    assert masked.endswith("9c34")
    assert "..." in masked
    assert len(masked) < len(token)


def test_embed_snippets_contain_token_and_styling():
    snippets = generate_embed_snippets(
        "pub_live_sampletoken12345",
        {
            "agent_title": "Acme Bot",
            "primary_color": "#0066FF",
            "widget_position": "bottom-right",
            "theme": "dark",
            "widget_mode": "floating",
        },
        base_url="https://nova.meridian.com",
    )
    assert "script" in snippets
    assert "iframe" in snippets
    assert "standalone_url" in snippets
    assert "PREVIEW ONLY: Meridian Nova Agent Widget Prototype" in snippets["script"]
    assert "PREVIEW ONLY: Meridian Nova Embedded Chat Panel Prototype" in snippets["iframe"]
    assert "pub_live_sampletoken12345" in snippets["script"]
    assert "data-color=\"#0066FF\"" in snippets["script"]
    assert "title=\"Acme Bot\"" in snippets["iframe"]
    assert "theme=dark" in snippets["standalone_url"]


# ── 4. Publication Lifecycle & Ownership Integration Tests ────────────────

def test_publication_lifecycle_create_read_update_rotate_revoke(monkeypatch):
    fake_col = FakePublicationsCollection()
    monkeypatch.setattr(publication_service, "_collection", lambda: fake_col)

    user_a = {"_id": "user_a_123", "name": "Alice"}
    user_b = {"_id": "user_b_456", "name": "Bob"}

    agent_a = {
        "agent_id": "agent_alpha",
        "_id": ObjectId(),
        "name": "Alpha Agent",
        "user_id": "user_a_123",
        "agent_kind": "custom",
        "status": "active",
    }

    async def fake_get_accessible_agent(agent_id, user_id, include_inactive_owner=True):
        if agent_id == "agent_alpha" and user_id == "user_a_123":
            return agent_a
        raise HTTPException(status_code=404, detail="Agent not found")

    from nova.api.routes import agent_publications
    monkeypatch.setattr(agent_publications, "get_accessible_agent", fake_get_accessible_agent)

    req = MockRequest()

    # Step A: User A creates publication
    create_body = AgentPublicationCreateRequest(
        agent_title="Alpha Public Bot",
        primary_color="#7C3AED",
        allowed_origins=["https://acme.com", "https://portal.acme.com"],
    )
    created = asyncio.run(
        publish_agent_to_website("agent_alpha", create_body, req, current_user=user_a)
    )

    assert created.status == "active"
    assert created.agent_id == "agent_alpha"
    assert created.agent_title == "Alpha Public Bot"
    assert created.primary_color == "#7C3AED"
    assert created.publish_token is not None
    assert created.publish_token.startswith("pub_live_")
    assert created.token_masked.startswith("pub_live_")

    # Verify that raw token is NOT stored in the database document
    raw_db_doc = fake_col.docs["agent_alpha"]
    assert raw_db_doc["token_hash"] == hash_publication_token(created.publish_token)
    assert created.publish_token not in raw_db_doc.values()

    # Step B: User B cannot create duplicate publication for User A's agent (Ownership check blocks)
    with pytest.raises(HTTPException) as exc_b_create:
        asyncio.run(
            publish_agent_to_website("agent_alpha", create_body, req, current_user=user_b)
        )
    assert exc_b_create.value.status_code == 404

    # Step C: User A duplicate create triggers 409 Conflict
    with pytest.raises(HTTPException) as exc_duplicate:
        asyncio.run(
            publish_agent_to_website("agent_alpha", create_body, req, current_user=user_a)
        )
    assert exc_duplicate.value.status_code == 409
    assert "already exists" in exc_duplicate.value.detail

    # Step D: User A reads publication settings (Raw token must be None, masked token present)
    read_pub = asyncio.run(
        get_agent_publication("agent_alpha", req, current_user=user_a)
    )
    assert read_pub.publish_token is None
    assert read_pub.token_masked == created.token_masked
    assert read_pub.allowed_origins == ["https://acme.com", "https://portal.acme.com"]

    # Step E: User B cannot read User A's publication
    with pytest.raises(HTTPException) as exc_b_read:
        asyncio.run(
            get_agent_publication("agent_alpha", req, current_user=user_b)
        )
    assert exc_b_read.value.status_code == 404

    # Step F: User A updates publication settings (PATCH) to disabled
    update_body = AgentPublicationUpdateRequest(
        status="disabled",
        primary_color="#0066FF",
        allowed_origins=["https://acme.com", "https://partner.acme.com"],
    )
    updated = asyncio.run(
        update_agent_publication("agent_alpha", update_body, req, current_user=user_a)
    )
    assert updated.status == "disabled"
    assert updated.primary_color == "#0066FF"
    assert updated.allowed_origins == ["https://acme.com", "https://partner.acme.com"]
    assert updated.publish_token is None

    # Step G: User A rotates token while publication is disabled; disabled status must be preserved
    old_hash = raw_db_doc["token_hash"]
    rotated = asyncio.run(
        rotate_agent_publication_token("agent_alpha", req, current_user=user_a)
    )
    assert rotated.new_publish_token.startswith("pub_live_")
    assert rotated.new_publish_token != created.publish_token
    assert rotated.status == "disabled"
    assert fake_col.docs["agent_alpha"]["status"] == "disabled"
    # In database, the old hash must be replaced
    assert fake_col.docs["agent_alpha"]["token_hash"] != old_hash
    assert fake_col.docs["agent_alpha"]["token_hash"] == hash_publication_token(rotated.new_publish_token)

    # Re-enable publication
    re_enabled = asyncio.run(
        update_agent_publication("agent_alpha", AgentPublicationUpdateRequest(status="active"), req, current_user=user_a)
    )
    assert re_enabled.status == "active"

    # Step H: User B cannot rotate User A's token
    with pytest.raises(HTTPException) as exc_b_rotate:
        asyncio.run(
            rotate_agent_publication_token("agent_alpha", req, current_user=user_b)
        )
    assert exc_b_rotate.value.status_code == 404
    assert exc_b_rotate.value.status_code == 404

    # Step I: User A revokes publication (DELETE)
    revoke_res = asyncio.run(
        delete_agent_publication("agent_alpha", current_user=user_a)
    )
    assert revoke_res.status_code == 204
    assert fake_col.docs["agent_alpha"]["status"] == "revoked"

    # Step J: After revocation, GET returns 404
    with pytest.raises(HTTPException) as exc_revoked_get:
        asyncio.run(
            get_agent_publication("agent_alpha", req, current_user=user_a)
        )
    assert exc_revoked_get.value.status_code == 404

    # Step K: After revocation, PATCH returns 410 Gone (Cannot reactivate via normal update)
    with pytest.raises(HTTPException) as exc_revoked_patch:
        asyncio.run(
            update_agent_publication("agent_alpha", update_body, req, current_user=user_a)
        )
    assert exc_revoked_patch.value.status_code == 410

    # Step L: After revocation, token rotate returns 410 Gone
    with pytest.raises(HTTPException) as exc_revoked_rotate:
        asyncio.run(
            rotate_agent_publication_token("agent_alpha", req, current_user=user_a)
        )
    assert exc_revoked_rotate.value.status_code == 410

    # Step M: User A can cleanly re-publish the agent with a fresh token after revocation
    new_create = asyncio.run(
        publish_agent_to_website("agent_alpha", create_body, req, current_user=user_a)
    )
    assert new_create.status == "active"
    assert new_create.publish_token != created.publish_token


def test_create_publication_handles_duplicate_key_race_condition(monkeypatch):
    from pymongo.errors import DuplicateKeyError

    class RaceConditionCollection:
        async def find_one(self, query):
            return None  # Pretend find_one didn't see existing doc due to concurrent race

        async def insert_one(self, document):
            raise DuplicateKeyError("E11000 duplicate key error collection: agent_publications index: uq_agent_publications_agent_id")

    monkeypatch.setattr(publication_service, "_collection", lambda: RaceConditionCollection())

    agent = {"agent_id": "agent_race", "name": "Race Agent"}
    body = AgentPublicationCreateRequest()

    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            publication_service.create_publication(agent, body, owner_id="user_123")
        )
    assert exc.value.status_code == 409
    assert "already exists" in exc.value.detail
