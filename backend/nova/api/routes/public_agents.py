"""Public API router for website-published agent visitor sessions and isolated execution."""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from nova.agent_hub.publishing.schemas import (
    PublicAgentProfileResponse,
    PublicAgentRunRequest,
    PublicAgentRunResponse,
    PublicThreadHistoryResponse,
    VisitorSessionCreateRequest,
    VisitorSessionResponse,
)
from nova.agent_hub.publishing.public_execution_service import PublicExecutionBroker
from nova.observability.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/api/public/agents", tags=["Public Agents"])


def _apply_cors(response: Response, allowed_origin: Optional[str]) -> None:
    """Attaches standard CORS headers when an allowed origin is identified."""
    if allowed_origin and response and hasattr(response, "headers"):
        response.headers["Access-Control-Allow-Origin"] = allowed_origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Vary"] = "Origin"


def resolve_publish_token(
    publish_token: Optional[str] = None,
    x_publication_token: Any = Header(None, alias="X-Publication-Token"),
) -> str:
    """
    Extracts publication token from header (preferred for zero-URL-leakage) or path parameter.
    If the X-Publication-Token header is present, it takes precedence.
    """
    if isinstance(x_publication_token, str) and x_publication_token.strip():
        return x_publication_token.strip()
    if isinstance(publish_token, str) and publish_token.strip():
        return publish_token.strip()
    return ""


async def get_current_visitor_session(
    publish_token: Optional[str] = None,
    authorization: Optional[str] = Header(None, alias="Authorization"),
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
) -> dict[str, Any]:
    """Dependency that extracts and validates the visitor session token scoped to this publication."""
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Visitor session authorization header required",
        )
    token = resolve_publish_token(publish_token, x_publication_token)
    expected_pub_id = None
    if token:
        pub = await PublicExecutionBroker.get_active_publication(token)
        expected_pub_id = str(pub["_id"])

    session = await PublicExecutionBroker.verify_visitor_session(
        authorization,
        expected_publication_id=expected_pub_id,
    )
    return session


# ── CORS Preflight Options ──────────────────────────────────────────────────

@router.options("/profile")
@router.options("/sessions")
@router.options("/run")
@router.options("/threads/{thread_id}/messages")
async def public_preflight_cors_direct(
    request: Request,
    response: Response,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """Handles CORS preflight OPTIONS requests for direct endpoints."""
    token = resolve_publish_token("", x_publication_token)
    allowed_origin = None
    if token:
        try:
            pub = await PublicExecutionBroker.get_active_publication(token)
            raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
            allowed_origin = PublicExecutionBroker.validate_origin(pub, raw_origin)
        except Exception:
            pass
    elif request and hasattr(request, "headers") and request.headers.get("origin"):
        allowed_origin = request.headers.get("origin")

    if response and hasattr(response, "headers"):
        if allowed_origin:
            response.headers["Access-Control-Allow-Origin"] = allowed_origin
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Requested-With, X-Publication-Token"
            response.headers["Access-Control-Max-Age"] = "86400"
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers["Vary"] = "Origin"

        response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.options("/{publish_token}")
@router.options("/{publish_token}/{rest_of_path:path}")
async def public_preflight_cors(
    publish_token: str,
    request: Request,
    response: Response,
    rest_of_path: Optional[str] = None,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """
    Handles CORS preflight OPTIONS requests strictly according to the publication's origin policy.
    Rejects unauthorized origins with HTTP 403.
    """
    token = resolve_publish_token(publish_token, x_publication_token)
    pub = await PublicExecutionBroker.get_active_publication(token)
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    allowed_origin = PublicExecutionBroker.validate_origin(pub, raw_origin)

    if response and hasattr(response, "headers"):
        if allowed_origin:
            response.headers["Access-Control-Allow-Origin"] = allowed_origin
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Requested-With, X-Publication-Token"
            response.headers["Access-Control-Max-Age"] = "86400"
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers["Vary"] = "Origin"

        response.status_code = status.HTTP_204_NO_CONTENT
    return response


# ── Profile Endpoints ───────────────────────────────────────────────────────

@router.get(
    "/profile",
    response_model=PublicAgentProfileResponse,
    summary="Get public agent profile and appearance (header-authenticated)",
)
async def get_public_agent_profile_header(
    request: Request,
    response: Response,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """Returns profile for requests using the X-Publication-Token header without token in the URL."""
    token = resolve_publish_token("", x_publication_token)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Publication token required in X-Publication-Token header",
        )
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    profile, allowed_origin = await PublicExecutionBroker.get_public_profile(token, raw_origin=raw_origin)
    _apply_cors(response, allowed_origin)
    return profile


@router.get(
    "/{publish_token}",
    response_model=PublicAgentProfileResponse,
    summary="Get public agent profile and appearance",
)
async def get_public_agent_profile(
    publish_token: str,
    request: Request,
    response: Response,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """
    Returns sanitized visual appearance and initial greeting for a published agent.
    Never exposes internal prompts, tools, credentials, or owner IDs.
    """
    token = resolve_publish_token(publish_token, x_publication_token)
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    profile, allowed_origin = await PublicExecutionBroker.get_public_profile(
        token,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return profile


# ── Session Endpoints ───────────────────────────────────────────────────────

@router.post(
    "/sessions",
    response_model=VisitorSessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create anonymous visitor session (header-authenticated)",
)
async def create_visitor_session_header(
    request: Request,
    response: Response,
    payload: Optional[VisitorSessionCreateRequest] = None,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """Creates a visitor session using X-Publication-Token header without exposing token in URL."""
    token = resolve_publish_token("", x_publication_token)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Publication token required in X-Publication-Token header",
        )
    raw_origin = (request.headers.get("origin") if (request and hasattr(request, "headers")) else None) or (payload.origin if payload else None)
    sess_resp, allowed_origin = await PublicExecutionBroker.create_visitor_session(token, raw_origin=raw_origin)
    _apply_cors(response, allowed_origin)
    return sess_resp


@router.post(
    "/{publish_token}/sessions",
    response_model=VisitorSessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create anonymous visitor session",
)
async def create_visitor_session(
    publish_token: str,
    request: Request,
    response: Response,
    payload: Optional[VisitorSessionCreateRequest] = None,
    x_publication_token: Optional[str] = Header(None, alias="X-Publication-Token"),
):
    """
    Initiates an anonymous visitor session with synthetic guest identity and dedicated thread.
    Validates origin against publication policy and issues a short-lived token.
    """
    token = resolve_publish_token(publish_token, x_publication_token)
    raw_origin = (request.headers.get("origin") if (request and hasattr(request, "headers")) else None) or (payload.origin if payload else None)
    sess_resp, allowed_origin = await PublicExecutionBroker.create_visitor_session(
        token,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return sess_resp


# ── Run Endpoints ───────────────────────────────────────────────────────────

@router.post(
    "/run",
    response_model=PublicAgentRunResponse,
    summary="Execute isolated public agent turn (header/session-authenticated)",
)
async def execute_public_agent_run_header(
    run_req: PublicAgentRunRequest,
    request: Request,
    response: Response,
    session: dict[str, Any] = Depends(get_current_visitor_session),
):
    """Executes a turn without token in URL, authenticated via Authorization header."""
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    run_resp, allowed_origin = await PublicExecutionBroker.execute_public_turn(
        session=session,
        request=run_req,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return run_resp


@router.post(
    "/{publish_token}/run",
    response_model=PublicAgentRunResponse,
    summary="Execute isolated public agent turn",
)
async def execute_public_agent_run(
    publish_token: str,
    run_req: PublicAgentRunRequest,
    request: Request,
    response: Response,
    session: dict[str, Any] = Depends(get_current_visitor_session),
):
    """
    Executes a turn in strict isolation:
    - Default-deny all tools and integrations.
    - Partitioned to visitor session and public thread.
    - Protected by per-session and per-publication rate limits and daily turn quotas.
    """
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    run_resp, allowed_origin = await PublicExecutionBroker.execute_public_turn(
        session=session,
        request=run_req,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return run_resp


# ── Thread History Endpoints ────────────────────────────────────────────────

@router.get(
    "/threads/{thread_id}/messages",
    response_model=PublicThreadHistoryResponse,
    summary="Get conversation history for visitor session thread (session-authenticated)",
)
async def get_public_thread_messages_header(
    thread_id: str,
    request: Request,
    response: Response,
    session: dict[str, Any] = Depends(get_current_visitor_session),
):
    """Returns conversation history without token in URL, scoped strictly to the session's bound thread."""
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    hist_resp, allowed_origin = await PublicExecutionBroker.get_public_thread_messages(
        session=session,
        thread_id=thread_id,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return hist_resp


@router.get(
    "/{publish_token}/threads/{thread_id}/messages",
    response_model=PublicThreadHistoryResponse,
    summary="Get conversation history for visitor session thread",
)
async def get_public_thread_messages(
    publish_token: str,
    thread_id: str,
    request: Request,
    response: Response,
    session: dict[str, Any] = Depends(get_current_visitor_session),
):
    """Returns conversation history scoped strictly to the session's bound thread."""
    raw_origin = request.headers.get("origin") if (request and hasattr(request, "headers")) else None
    hist_resp, allowed_origin = await PublicExecutionBroker.get_public_thread_messages(
        session=session,
        thread_id=thread_id,
        raw_origin=raw_origin,
    )
    _apply_cors(response, allowed_origin)
    return hist_resp
