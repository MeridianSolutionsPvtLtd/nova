"""Exercise real WebSocket handshakes, JWT authentication and event delivery."""

import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import jwt
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from nova.settings import settings
from nova.orchestration.trace import TraceManager
from nova.auth.dependencies import get_current_user
from nova.api.routes.trace import router


ALICE = "0123456789abcdef01234567"
BOB = "abcdef0123456789abcdef01"


class Users:
    async def find_one(self, query):
        if str(query["_id"]) in {ALICE, BOB}:
            return {"_id": query["_id"]}


class TraceWebSocketTests(unittest.TestCase):
    def setUp(self):
        self.secret = patch.object(settings, "JWT_SECRET", "trace-tests-only-secret-at-least-32-bytes")
        self.secret.start()
        self.addCleanup(self.secret.stop)
        self.users = patch("nova.auth.dependencies.get_users_collection", return_value=Users())
        self.users.start()
        self.addCleanup(self.users.stop)
        # Tokens are checked against a revocation list in MongoDB; none are revoked here.
        self.revoked = patch("nova.auth.dependencies.is_token_revoked", return_value=False)
        self.revoked.start()
        self.addCleanup(self.revoked.stop)
        self.origins = patch.object(settings, "CORS_ORIGINS", ["https://arena.example"])
        self.origins.start()
        self.addCleanup(self.origins.stop)
        TraceManager._listeners.clear()
        self.addCleanup(TraceManager._listeners.clear)
        self.app = FastAPI()
        self.app.include_router(router)

        @self.app.post("/emit")
        async def emit(body: dict, user=Depends(get_current_user)):
            # asyncio.to_thread propagates the authenticated request context.
            await asyncio.to_thread(TraceManager.emit, "trace_test", body)
            return {"ok": True}

        self.client = TestClient(self.app)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def token(self, user=ALICE, kind="access", expired=False):
        return jwt.encode({
            "sub": user, "type": kind, "jti": f"jti-{user}-{kind}", "token_version": 1,
            "exp": datetime.now(timezone.utc) + timedelta(minutes=-1 if expired else 5),
        }, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)

    def emit(self, event, user=ALICE):
        response = self.client.post("/emit", json=event, headers={"Authorization": f"Bearer {self.token(user)}"})
        self.assertEqual(response.status_code, 200)

    def test_authenticated_browser_receives_worker_thread_events_and_cleans_up(self):
        with self.client.websocket_connect(
            f"/api/ws/trace/trace_test?token={self.token()}", headers={"Origin": "https://arena.example"}
        ) as ws:
            self.emit({"node": "planner", "status": "started"})
            self.assertEqual(ws.receive_json(), {"node": "planner", "status": "started"})
        self.assertEqual(TraceManager._listeners, {})

    def test_header_auth_and_access_token_query_are_supported(self):
        for url, headers in [
            ("/api/ws/trace/trace_test", {"Authorization": f"Bearer {self.token()}"}),
            (f"/api/ws/trace/trace_test?access_token={self.token()}", {}),
        ]:
            with self.client.websocket_connect(url, headers=headers) as ws:
                self.emit({"status": "done"})
                self.assertEqual(ws.receive_json(), {"status": "done"})

    def test_missing_invalid_expired_refresh_and_unknown_users_are_rejected(self):
        for token in ["", "invalid", self.token(expired=True), self.token(kind="refresh"),
                      self.token(user="000000000000000000000000"), self.token(user="bad-id")]:
            with self.subTest(token_case=token[:8]):
                with self.assertRaises(WebSocketDisconnect):
                    with self.client.websocket_connect(f"/api/ws/trace/trace_test?token={token}"):
                        self.fail("Unauthenticated connection accepted")
        self.assertEqual(TraceManager._listeners, {})

    def test_other_origin_is_rejected(self):
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect(
                f"/api/ws/trace/trace_test?token={self.token()}", headers={"Origin": "https://other.example"}
            ):
                self.fail("Untrusted origin accepted")

    def test_same_trace_id_is_isolated_by_user(self):
        with self.client.websocket_connect(f"/api/ws/trace/trace_test?token={self.token()}") as alice:
            with self.client.websocket_connect(f"/api/ws/trace/trace_test?token={self.token(BOB)}") as bob:
                self.emit({"owner": "alice"})
                self.emit({"owner": "bob"}, BOB)
                self.assertEqual(alice.receive_json(), {"owner": "alice"})
                self.assertEqual(bob.receive_json(), {"owner": "bob"})

    def test_closing_one_subscriber_preserves_the_other(self):
        url = f"/api/ws/trace/trace_test?token={self.token()}"
        with self.client.websocket_connect(url) as first:
            with self.client.websocket_connect(url) as second:
                self.emit({"status": "started"})
                self.assertEqual(first.receive_json(), {"status": "started"})
                self.assertEqual(second.receive_json(), {"status": "started"})
            self.emit({"status": "completed"})
            self.assertEqual(first.receive_json(), {"status": "completed"})
        self.assertEqual(TraceManager._listeners, {})


if __name__ == "__main__":
    unittest.main()
