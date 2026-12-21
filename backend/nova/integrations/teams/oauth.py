
import logging
from datetime import datetime, timedelta, timezone

import msal
from pymongo import ASCENDING

from nova.settings import settings
from nova.storage.mongo import get_db

logger = logging.getLogger(__name__)

OAUTH_STATES_COLLECTION = "teams_oauth_states"

MICROSOFT_SCOPES = [
    "email",
    "User.Read",
]


def _get_msal_client():
    if not all([
        settings.MICROSOFT_CLIENT_ID,
        settings.MICROSOFT_CLIENT_SECRET,
        settings.MICROSOFT_TENANT_ID,
        settings.MICROSOFT_REDIRECT_URI,
    ]):
        raise RuntimeError("Microsoft OAuth configuration is incomplete")

    authority = (
        f"https://login.microsoftonline.com/"
        f"{settings.MICROSOFT_TENANT_ID}"
    )

    return msal.ConfidentialClientApplication(
        client_id=settings.MICROSOFT_CLIENT_ID,
        client_credential=settings.MICROSOFT_CLIENT_SECRET,
        authority=authority,
    )


async def create_oauth_flow(
    user_id: str,
    agent_id: str,
    replace_existing: bool = False,
    frontend_origin: str | None = None,
) -> str:
    """Create a short-lived OAuth flow tied to a Nova user and agent."""

    db = get_db()
    states = db[OAUTH_STATES_COLLECTION]

    await states.create_index(
        [("expires_at", ASCENDING)],
        expireAfterSeconds=0,
    )

    client = _get_msal_client()

    flow = client.initiate_auth_code_flow(
        scopes=MICROSOFT_SCOPES,
        redirect_uri=settings.MICROSOFT_REDIRECT_URI,
    )

    if "error" in flow:
        logger.error("Microsoft OAuth flow creation failed: %s", flow.get("error"))
        raise RuntimeError("Could not initialize Microsoft sign-in")

    state = flow.get("state")
    if not state:
        raise RuntimeError("Microsoft OAuth did not return a state value")

    now = datetime.now(timezone.utc)

    await states.insert_one({
        "_id": state,
        "user_id": str(user_id),
        "agent_id": agent_id,
        "replace_existing": replace_existing,
        "frontend_origin": frontend_origin,
        "flow": flow,
        "created_at": now,
        "expires_at": now + timedelta(minutes=10),
    })

    return flow["auth_uri"]


async def complete_oauth_flow(auth_response: dict) -> dict:
    """Validate OAuth state and exchange the authorization code."""

    state = auth_response.get("state")
    if not state:
        raise ValueError("Missing OAuth state")

    db = get_db()
    states = db[OAUTH_STATES_COLLECTION]

    # Atomically consume the state to prevent replay.
    state_record = await states.find_one_and_delete({"_id": state})

    if not state_record:
        raise ValueError("Invalid, expired, or already-used OAuth state")

    expires_at = state_record["expires_at"]

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at <= datetime.now(timezone.utc):
        raise ValueError("OAuth state has expired")

    client = _get_msal_client()

    result = client.acquire_token_by_auth_code_flow(
        auth_code_flow=state_record["flow"],
        auth_response=auth_response,
        scopes=MICROSOFT_SCOPES,
    )

    if "error" in result:
        logger.error(
            "Microsoft OAuth exchange failed: %s | Description: %s | Error code: %s",
            result.get("error"),
            result.get("error_description"),
            result.get("error_codes"),
        )
        raise ValueError("Microsoft sign-in failed")

    claims = result.get("id_token_claims")
    if not claims:
        raise ValueError("Microsoft did not return validated identity claims")

    oid = claims.get("oid")
    tid = claims.get("tid")

    if not oid or not tid:
        raise ValueError("Microsoft identity is missing required claims")

    if tid.lower() != settings.MICROSOFT_TENANT_ID.lower():
        raise ValueError("Microsoft account belongs to an unexpected tenant")

    return {
        "user_id": state_record["user_id"],
        "agent_id": state_record["agent_id"],
        "replace_existing": state_record.get("replace_existing", False),
        "frontend_origin": state_record.get("frontend_origin"),
        "oid": oid,
        "tid": tid,
        "email": claims.get("preferred_username") or claims.get("email"),
        "name": claims.get("name"),
        "linked_at": datetime.now(timezone.utc),
    }
