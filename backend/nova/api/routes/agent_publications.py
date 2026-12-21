"""Owner-scoped publication management endpoints for website embedding."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status

from nova.auth.dependencies import get_current_user
from nova.agent_hub.publishing.schemas import (
    AgentPublicationCreateRequest,
    AgentPublicationResponse,
    AgentPublicationUpdateRequest,
    TokenRotationResponse,
)
from nova.agents.service import get_accessible_agent
from nova.agent_hub.publishing.publication_service import (
    create_publication,
    get_publication_by_agent,
    rotate_publication_token,
    revoke_publication,
    update_publication,
)

router = APIRouter(prefix="/api/agents", tags=["Agent Publications"])


def _extract_base_url(request: Request) -> str:
    """Extract host base URL from request headers, respecting forward proxies."""
    forwarded_proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    forwarded_host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    if forwarded_host:
        return f"{forwarded_proto}://{forwarded_host}"
    return str(request.base_url).rstrip("/")


@router.post(
    "/{agent_id}/publication",
    response_model=AgentPublicationResponse,
    status_code=status.HTTP_201_CREATED,
)
async def publish_agent_to_website(
    agent_id: str,
    body: AgentPublicationCreateRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """
    Publish an owned agent to an external website.
    Returns full publication details including the newly generated, high-entropy plaintext
    token and embed code snippets.
    """
    owner_id = str(current_user["_id"])
    agent = await get_accessible_agent(agent_id, owner_id, include_inactive_owner=True)
    base_url = _extract_base_url(request)
    return await create_publication(agent, body, owner_id, base_url=base_url)


@router.get(
    "/{agent_id}/publication",
    response_model=AgentPublicationResponse,
)
async def get_agent_publication(
    agent_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """
    Retrieve current website publication settings for an owned agent.
    Returns masked token; plaintext token is never exposed after creation/rotation.
    """
    owner_id = str(current_user["_id"])
    agent = await get_accessible_agent(agent_id, owner_id, include_inactive_owner=True)
    base_url = _extract_base_url(request)
    return await get_publication_by_agent(agent["agent_id"], owner_id, base_url=base_url)


@router.patch(
    "/{agent_id}/publication",
    response_model=AgentPublicationResponse,
)
async def update_agent_publication(
    agent_id: str,
    body: AgentPublicationUpdateRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """
    Update publication appearance, allowed origins, rate limits, or status (active/disabled).
    Rejects enabling public tools in this release.
    """
    owner_id = str(current_user["_id"])
    agent = await get_accessible_agent(agent_id, owner_id, include_inactive_owner=True)
    base_url = _extract_base_url(request)
    return await update_publication(agent["agent_id"], body, owner_id, base_url=base_url)


@router.post(
    "/{agent_id}/publication/rotate-token",
    response_model=TokenRotationResponse,
)
async def rotate_agent_publication_token(
    agent_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """
    Rotate public token for an owned agent.
    Immediately invalidates the previous token hash and returns a new plaintext token.
    """
    owner_id = str(current_user["_id"])
    agent = await get_accessible_agent(agent_id, owner_id, include_inactive_owner=True)
    base_url = _extract_base_url(request)
    return await rotate_publication_token(agent["agent_id"], owner_id, base_url=base_url)


@router.delete(
    "/{agent_id}/publication",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_agent_publication(
    agent_id: str,
    current_user: dict = Depends(get_current_user),
):
    """
    Revoke website publication access for an owned agent.
    Marks status as 'revoked' and prevents further visitor access.
    """
    owner_id = str(current_user["_id"])
    agent = await get_accessible_agent(agent_id, owner_id, include_inactive_owner=True)
    await revoke_publication(agent["agent_id"], owner_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
