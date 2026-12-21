"""Isolated execution broker and public visitor session service for website-published agents."""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone
import math
import secrets
from typing import Any, Optional
import uuid

from bson import ObjectId
from fastapi import HTTPException, status
import jwt
from pymongo import ReturnDocument

from nova.settings import settings
from nova.storage.mongo import get_db
from nova.agent_hub.publishing.schemas import (
    PublicAgentProfileResponse,
    PublicAgentRunRequest,
    PublicAgentRunResponse,
    PublicThreadHistoryResponse,
    PublicThreadMessage,
    VisitorSessionResponse,
    normalize_origin,
)
from nova.agent_hub.publishing.publication_service import (
    _collection,
    _public_threads_collection,
    _utcnow,
    _visitor_sessions_collection,
    hash_publication_token,
)
from nova.auth.rate_limiter import get_rate_limiter
from nova.orchestration.graph import AgentExecutor
from nova.security.guardrails import GuardrailEngine
from nova.observability.logger import get_logger

logger = get_logger(__name__)

VISITOR_SESSION_PREFIX = "vsess_"
VISITOR_SESSION_TTL_HOURS = 24
PUBLIC_THREAD_TTL_DAYS = 30


class TurnReservationTicket:
    """Tracks a single turn quota reservation with idempotent rollback and commit guarantees."""

    def __init__(self, pub_id: Any, date_str: str, reservation_id: str):
        self.pub_id = pub_id
        self.date_str = date_str
        self.reservation_id = reservation_id
        self.is_committed = False
        self.is_rolled_back = False

    async def commit(self) -> None:
        """Finalizes the turn reservation on successful turn completion. Cannot be rolled back once committed."""
        if self.is_committed or self.is_rolled_back:
            return
        self.is_committed = True
        try:
            col = _collection()
            await col.update_one(
                {"_id": self.pub_id},
                {"$pull": {"active_reservations": self.reservation_id}},
            )
        except Exception as exc:
            logger.warning(f"Failed to clear reservation ticket {self.reservation_id}: {exc}")

    async def rollback(self) -> None:
        """Rolls back the reserved turn slot at most once, and only for this specific request and date."""
        if self.is_committed or self.is_rolled_back:
            return
        self.is_rolled_back = True
        try:
            col = _collection()
            await col.update_one(
                {
                    "_id": self.pub_id,
                    "turn_count_date": self.date_str,
                    "active_reservations": self.reservation_id,
                    "turn_count_today": {"$gt": 0},
                },
                {
                    "$inc": {"turn_count_today": -1},
                    "$pull": {"active_reservations": self.reservation_id},
                },
            )
        except Exception as exc:
            logger.warning(f"Failed to rollback reservation ticket {self.reservation_id}: {exc}")


class PublicExecutionBroker:
    """Isolated execution engine and session manager for public website visitors."""

    @staticmethod
    def resolve_publication_by_token(token: str, col=None) -> dict[str, Any]:
        """
        Resolves a publication by hashing the incoming plaintext token.
        Plaintext tokens are never stored or logged.
        """
        if not token or not token.strip():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Publication token required",
            )
        token_hash = hash_publication_token(token.strip())
        return token_hash

    @classmethod
    async def get_active_publication(cls, token: str) -> dict[str, Any]:
        """
        Resolves and verifies an active publication.
        Enforces lifecycle states: active, disabled (423), revoked (410).
        """
        token_hash = cls.resolve_publication_by_token(token)
        col = _collection()
        doc = await col.find_one({"token_hash": token_hash})
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Agent publication not found or invalid token",
            )

        pub_status = doc.get("status", "active")
        if pub_status == "revoked":
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Agent publication has been revoked",
            )
        if pub_status == "disabled":
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail="Agent publication is currently disabled",
            )
        return doc

    @staticmethod
    def validate_origin(publication: dict[str, Any], raw_origin: Optional[str]) -> Optional[str]:
        """
        Enforces the publication's configured exact-origin policy.
        Returns the normalized origin if allowed, or None if no Origin was provided.
        Rejects forbidden origins with HTTP 403.
        """
        if not raw_origin:
            return None

        clean = normalize_origin(raw_origin)
        allowed = publication.get("allowed_origins") or []
        if allowed and clean not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Origin '{raw_origin}' is not permitted for this publication",
            )
        return clean

    @classmethod
    async def get_public_profile(
        cls,
        token: str,
        raw_origin: Optional[str] = None,
    ) -> tuple[PublicAgentProfileResponse, Optional[str]]:
        """
        Returns sanitized agent appearance metadata.
        Never exposes prompts, owner data, credentials, or internal configurations.
        """
        publication = await cls.get_active_publication(token)
        allowed_origin = cls.validate_origin(publication, raw_origin)
        appearance = publication.get("appearance", {})

        profile = PublicAgentProfileResponse(
            publication_id=str(publication["_id"]),
            agent_title=str(appearance.get("agent_title") or "Meridian Nova Agent"),
            greeting_message=str(
                appearance.get("greeting_message") or "Hello! How can I assist you today?"
            ),
            placeholder_text=str(
                appearance.get("placeholder_text") or "Ask a question or type a command…"
            ),
            widget_mode=appearance.get("widget_mode", "floating"),
            theme=appearance.get("theme", "light"),
            primary_color=str(appearance.get("primary_color") or "#0066FF"),
            widget_position=appearance.get("widget_position", "bottom-right"),
            show_powered_by=bool(appearance.get("show_powered_by", True)),
            supports_files=False,
        )
        return profile, allowed_origin

    @classmethod
    async def create_visitor_session(
        cls,
        token: str,
        raw_origin: Optional[str] = None,
    ) -> tuple[VisitorSessionResponse, Optional[str]]:
        """
        Issues a short-lived visitor session with server-controlled claims.
        Tied strictly to synthetic guest identity and a single dedicated thread.
        """
        publication = await cls.get_active_publication(token)
        allowed_origin = cls.validate_origin(publication, raw_origin)

        # Rate limit session creation per publication to prevent session flooding
        limiter = get_rate_limiter()
        rate_limits = publication.get("rate_limits") or {}
        pub_limit = rate_limits.get("requests_per_minute_publication", 120)
        allowed, retry_after = limiter.check_and_consume(
            f"pub_session:{publication['_id']}",
            pub_limit,
            window_seconds=60,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many session requests for this publication",
                headers={"Retry-After": str(retry_after)},
            )

        session_id = f"sess_{secrets.token_hex(16)}"
        guest_id = f"guest_{secrets.token_hex(8)}"
        thread_id = f"pub_th_{secrets.token_hex(12)}"
        token_version = publication.get("token_version", 1)

        now = _utcnow()
        expires_at = now + timedelta(hours=VISITOR_SESSION_TTL_HOURS)
        threads_expires_at = now + timedelta(days=PUBLIC_THREAD_TTL_DAYS)

        # 1. Record visitor session (TTL 24 hours)
        sess_doc = {
            "session_id": session_id,
            "publication_id": str(publication["_id"]),
            "agent_id": str(publication["agent_id"]),
            "guest_id": guest_id,
            "thread_id": thread_id,
            "token_version": token_version,
            "origin": allowed_origin,
            "created_at": now,
            "expires_at": expires_at,
        }
        await _visitor_sessions_collection().insert_one(sess_doc)

        # 2. Record initial public thread (TTL 30 days)
        thread_doc = {
            "thread_id": thread_id,
            "publication_id": str(publication["_id"]),
            "agent_id": str(publication["agent_id"]),
            "guest_id": guest_id,
            "session_id": session_id,
            "messages": [],
            "created_at": now,
            "updated_at": now,
            "expires_at": threads_expires_at,
        }
        await _public_threads_collection().insert_one(thread_doc)

        # 3. Mint short-lived visitor JWT with explicit scoped claims and issuer
        jwt_claims = {
            "iss": "meridian-nova",
            "aud": "meridian-nova-visitor",
            "type": "visitor_session",
            "session_id": session_id,
            "guest_id": guest_id,
            "publication_id": str(publication["_id"]),
            "agent_id": str(publication["agent_id"]),
            "thread_id": thread_id,
            "token_version": token_version,
            "origin": allowed_origin,
            "iat": int(now.timestamp()),
            "exp": int(expires_at.timestamp()),
        }
        raw_jwt = jwt.encode(jwt_claims, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)
        session_token = f"{VISITOR_SESSION_PREFIX}{raw_jwt}"

        response = VisitorSessionResponse(
            session_token=session_token,
            thread_id=thread_id,
            expires_at=expires_at.isoformat(),
            session_ttl_seconds=VISITOR_SESSION_TTL_HOURS * 3600,
            rate_limits=publication.get("rate_limits", {}),
        )
        return response, allowed_origin

    @classmethod
    async def verify_visitor_session(
        cls,
        session_token: str,
        expected_publication_id: Optional[str] = None,
    ) -> dict[str, Any]:
        """
        Validates visitor session credentials.
        Verifies signature, algorithm allowlist, expiration, active publication lifecycle, and token version.
        """
        cleaned_token = (session_token or "").strip()
        if cleaned_token.lower().startswith("bearer "):
            cleaned_token = cleaned_token[7:].strip()
        if cleaned_token.startswith(VISITOR_SESSION_PREFIX):
            cleaned_token = cleaned_token[len(VISITOR_SESSION_PREFIX):].strip()

        try:
            payload = jwt.decode(
                cleaned_token,
                settings.JWT_SECRET,
                algorithms=[settings.JWT_ALGORITHM],
                issuer="meridian-nova",
                audience="meridian-nova-visitor",
            )
        except jwt.ExpiredSignatureError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Visitor session has expired",
            )
        except jwt.InvalidTokenError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid visitor session token",
            )

        if payload.get("type") != "visitor_session":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token type for visitor session",
            )

        pub_id = payload.get("publication_id")
        if not pub_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed visitor session claims",
            )

        if expected_publication_id and pub_id != expected_publication_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Visitor session is not valid for this publication",
            )

        # Verify publication status and token rotation version
        pub_col = _collection()
        try:
            obj_id = ObjectId(pub_id)
            pub = await pub_col.find_one({"_id": obj_id})
        except Exception:
            pub = await pub_col.find_one({"_id": pub_id})

        if not pub or pub.get("status") == "revoked":
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Agent publication has been revoked",
            )
        if pub.get("status") == "disabled":
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail="Agent publication is currently disabled",
            )

        # Robust rotation invalidation: Compare token_version integer
        token_ver = payload.get("token_version", 1)
        pub_ver = pub.get("token_version", 1)
        if token_ver != pub_ver:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Publication token has been rotated; visitor session invalidated",
            )

        # Verify session existence in visitor_sessions
        session_id = payload.get("session_id")
        sess_doc = await _visitor_sessions_collection().find_one({"session_id": session_id})
        if not sess_doc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Visitor session not found or expired",
            )

        # Application-level expiry check prior to MongoDB TTL background cycle
        sess_exp = sess_doc.get("expires_at")
        if sess_exp:
            if isinstance(sess_exp, str):
                sess_exp_dt = datetime.fromisoformat(sess_exp.replace("Z", "+00:00"))
            else:
                sess_exp_dt = sess_exp
            if sess_exp_dt.tzinfo is None:
                sess_exp_dt = sess_exp_dt.replace(tzinfo=timezone.utc)
            if sess_exp_dt <= _utcnow():
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Visitor session has expired",
                )

        return {
            "session_id": session_id,
            "guest_id": payload.get("guest_id"),
            "publication_id": pub_id,
            "agent_id": payload.get("agent_id"),
            "thread_id": payload.get("thread_id"),
            "origin": payload.get("origin"),
            "publication": pub,
        }

    @staticmethod
    async def reserve_turn_quota(publication: dict[str, Any]) -> TurnReservationTicket:
        """
        Atomically checks and reserves a turn quota slot in agent_publications.
        Returns a TurnReservationTicket that guarantees concurrency-safe commit or rollback.
        """
        pub_id = publication["_id"]
        rate_limits = publication.get("rate_limits") or {}
        daily_quota = rate_limits.get("daily_quota", 2000)

        now = _utcnow()
        today_str = now.strftime("%Y-%m-%d")

        tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        retry_after = max(1, int((tomorrow - now).total_seconds()))

        col = _collection()
        current_date = publication.get("turn_count_date")
        reservation_id = f"res_{uuid.uuid4().hex[:16]}"

        # Atomic transition to new day if rolled over
        if current_date != today_str:
            reset_doc = await col.find_one_and_update(
                {"_id": pub_id, "turn_count_date": {"$ne": today_str}},
                {
                    "$set": {
                        "turn_count_date": today_str,
                        "turn_count_today": 1,
                        "active_reservations": [reservation_id],
                    }
                },
                return_document=ReturnDocument.AFTER,
            )
            if reset_doc:
                return TurnReservationTicket(pub_id, today_str, reservation_id)

        # Atomic conditional increment if under quota
        reserved = await col.find_one_and_update(
            {"_id": pub_id, "turn_count_date": today_str, "turn_count_today": {"$lt": daily_quota}},
            {
                "$inc": {"turn_count_today": 1},
                "$push": {"active_reservations": reservation_id},
            },
            return_document=ReturnDocument.AFTER,
        )
        if not reserved:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily turn quota exceeded for this published agent",
                headers={"Retry-After": str(retry_after)},
            )
        return TurnReservationTicket(pub_id, today_str, reservation_id)

    @staticmethod
    async def rollback_turn_quota(pub_id: Any, today_str: str, reservation_id: Optional[str] = None) -> None:
        """Rolls back a reserved turn slot if turn execution fails unexpectedly."""
        try:
            col = _collection()
            query: dict[str, Any] = {
                "_id": pub_id,
                "turn_count_date": today_str,
                "turn_count_today": {"$gt": 0},
            }
            update: dict[str, Any] = {"$inc": {"turn_count_today": -1}}
            if reservation_id:
                query["active_reservations"] = reservation_id
                update["$pull"] = {"active_reservations": reservation_id}
            await col.update_one(query, update)
        except Exception as exc:
            logger.warning(f"Failed to rollback quota reservation: {exc}")

    @classmethod
    async def execute_public_turn(
        cls,
        session: dict[str, Any],
        request: PublicAgentRunRequest,
        raw_origin: Optional[str] = None,
    ) -> tuple[PublicAgentRunResponse, Optional[str]]:
        """
        Executes a turn in strict public isolation:
        - Default-deny tools (strips all tools/roles/privileges).
        - Bound to visitor session thread and synthetic guest identity.
        - Guardrail sanitization and prompt-injection checks.
        - Scoped to public_threads only.
        """
        publication = session["publication"]
        allowed_origin = cls.validate_origin(publication, raw_origin)

        # Thread isolation check
        if request.thread_id and request.thread_id != session["thread_id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Thread ID does not match visitor session",
            )

        # Rate limiting enforcement
        limiter = get_rate_limiter()
        rate_limits = publication.get("rate_limits") or {}
        sess_limit = rate_limits.get("requests_per_minute_session", 15)
        pub_limit = rate_limits.get("requests_per_minute_publication", 120)

        # 1. Per-session sliding window
        allowed, retry_after = limiter.check_and_consume(
            f"sess:{session['session_id']}",
            sess_limit,
            window_seconds=60,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Session rate limit exceeded",
                headers={"Retry-After": str(retry_after)},
            )

        # 2. Per-publication sliding window
        allowed, retry_after = limiter.check_and_consume(
            f"pub:{session['publication_id']}",
            pub_limit,
            window_seconds=60,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Publication rate limit exceeded",
                headers={"Retry-After": str(retry_after)},
            )

        # 3. Guardrails: input sanitization and prompt injection defense (checked BEFORE quota reservation)
        sanitized_query = GuardrailEngine.sanitize_text(request.message, max_len=4000)
        injection_signal = GuardrailEngine.analyze_prompt_injection(sanitized_query)
        if injection_signal.get("is_suspicious"):
            # Prompt injection blocked before quota reservation: zero quota consumed
            now = _utcnow()
            now_iso = now.isoformat()
            clean_response = (
                "I cannot process this request as it contains potential prompt override instructions. "
                "Please rephrase your question."
            )
            return (
                PublicAgentRunResponse(
                    status="error",
                    response=clean_response,
                    thread_id=session["thread_id"],
                    turn_id=f"turn_{uuid.uuid4().hex[:12]}",
                    completed_at=now_iso,
                ),
                allowed_origin,
            )

        # 4. Atomic daily turn quota reservation
        ticket = await cls.reserve_turn_quota(publication)

        try:
            # Retrieve agent blueprint directly without owner identity checks
            db = get_db()
            agent_doc = None
            if db is not None:
                agent_doc = await db.agents.find_one({"agent_id": session["agent_id"]})

            if not agent_doc:
                agent_doc = {
                    "agent_id": session["agent_id"],
                    "name": publication.get("appearance", {}).get("agent_title", "Agent"),
                    "description": "Public Website Agent",
                    "crew_roles": [],
                }

            # Enforce Default-Deny: Deeply strip all tools, integrations, credentials, and file access
            blueprint = copy.deepcopy(agent_doc)
            blueprint["tools"] = []
            blueprint["tool_refs"] = []
            blueprint["tool_metadata"] = []
            blueprint["allowed_tools"] = []
            blueprint["file_ids"] = []
            blueprint["file_paths"] = []
            blueprint["credentials"] = {}
            blueprint["mcp_servers"] = []
            for role in blueprint.get("crew_roles", []):
                if isinstance(role, dict):
                    role["assigned_tools"] = []
                    role["tools"] = []
            blueprint["executor_policy"] = {
                "disable_tools": True,
                "allow_write": False,
                "mode": "conversation",
            }

            # Retrieve recent conversation turns from public_threads
            threads_col = _public_threads_collection()
            thread_doc = await threads_col.find_one({"thread_id": session["thread_id"]})
            recent_turns = (thread_doc.get("messages", []) if thread_doc else [])[-8:]
            formatted_history = "\n".join(
                f"{'User' if m.get('role') == 'user' else 'Assistant'}: {m.get('content')}"
                for m in recent_turns
            )

            # Isolated execution via AgentExecutor under synthetic guest context
            try:
                exec_result = await AgentExecutor.run_async(
                    blueprint=blueprint,
                    query=sanitized_query,
                    conversation_history=formatted_history,
                    trace_id=f"pub_{uuid.uuid4().hex[:12]}",
                    user_id=session["guest_id"],
                    tenant_id=f"pub_tenant_{session['publication_id']}",
                    agent_id=session["agent_id"],
                    thread_id=session["thread_id"],
                    file_ids=[],
                    attachments=[],
                    attachment_context="",
                )
                raw_output = (
                    exec_result.get("message")
                    or exec_result.get("final_response")
                    or exec_result.get("crew_output")
                    or "I am ready to help. Please ask your question."
                )
                clean_response = GuardrailEngine.sanitize_text(raw_output)
                # Successful turn completion: commit ticket
                await ticket.commit()
            except Exception as exc:
                logger.error(f"Isolated public execution error: {exc}", exc_info=True)
                # Rollback reserved quota on execution failure
                await ticket.rollback()
                clean_response = "I am currently unable to process your request. Please try again later."
        except Exception as exc:
            await ticket.rollback()
            raise

        # Persist turn in public_threads
        now = _utcnow()
        now_iso = now.isoformat()
        turn_id = f"turn_{uuid.uuid4().hex[:12]}"
        user_msg = {"role": "user", "content": request.message, "timestamp": now_iso}
        asst_msg = {"role": "assistant", "content": clean_response, "timestamp": now_iso}

        await _public_threads_collection().update_one(
            {"thread_id": session["thread_id"]},
            {
                "$push": {"messages": {"$each": [user_msg, asst_msg]}},
                "$set": {"updated_at": now},
            },
        )

        return (
            PublicAgentRunResponse(
                status="success",
                response=clean_response,
                thread_id=session["thread_id"],
                turn_id=turn_id,
                completed_at=now_iso,
            ),
            allowed_origin,
        )

    @classmethod
    async def get_public_thread_messages(
        cls,
        session: dict[str, Any],
        thread_id: str,
        raw_origin: Optional[str] = None,
    ) -> tuple[PublicThreadHistoryResponse, Optional[str]]:
        """Retrieves conversation history scoped strictly to the session's bound thread."""
        publication = session["publication"]
        allowed_origin = cls.validate_origin(publication, raw_origin)

        if thread_id != session["thread_id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Thread ID does not match visitor session",
            )

        thread_doc = await _public_threads_collection().find_one({"thread_id": thread_id})
        if not thread_doc:
            return PublicThreadHistoryResponse(thread_id=thread_id, messages=[]), allowed_origin

        raw_messages = thread_doc.get("messages", [])
        messages = [
            PublicThreadMessage(
                role=m.get("role", "user"),
                content=m.get("content", ""),
                timestamp=m.get("timestamp", ""),
            )
            for m in raw_messages
        ]
        return PublicThreadHistoryResponse(thread_id=thread_id, messages=messages), allowed_origin
