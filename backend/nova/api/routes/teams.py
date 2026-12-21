
import json
import logging
from html import escape
from typing import Optional
from urllib.parse import quote_plus, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from bson import ObjectId

from nova.storage.mongo import get_db
from nova.settings import settings
from nova.auth.dependencies import get_current_user
from nova.agents.service import get_accessible_agent
from nova.integrations.teams.oauth import create_oauth_flow, complete_oauth_flow
from nova.integrations.teams.deployment import activate_deployment

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/teams/oauth", tags=["Teams OAuth"])


def _is_browser_request(request: Request) -> bool:
    accept = request.headers.get("accept", "")
    return "text/html" in accept or "*/*" in accept


def _safe_json_for_script(value) -> str:
    """Serialize JSON safely for inline <script> blocks without HTML breakout."""
    return (
        json.dumps(value)
        .replace("&", "\\u0026")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def resolve_allowed_frontend_origin(request: Request) -> Optional[str]:
    """Return the validated caller frontend origin for safe OAuth postMessage."""
    raw = (request.headers.get("origin") or request.headers.get("referer") or "").strip()
    if not raw:
        return None
    parsed = urlsplit(raw)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    candidate = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    hostname = (parsed.hostname or "").lower()
    configured_base = getattr(settings, "FRONTEND_URL", "").strip().rstrip("/")
    configured_parsed = urlsplit(configured_base) if configured_base else None
    configured_origin = (
        f"{configured_parsed.scheme}://{configured_parsed.netloc}".rstrip("/")
        if configured_parsed and configured_parsed.scheme and configured_parsed.netloc
        else None
    )
    allowed_cors = {
        item.strip().rstrip("/")
        for item in getattr(settings, "CORS_ORIGINS", [])
        if item and item.strip() != "*"
    }
    if (
        candidate == configured_origin
        or candidate in allowed_cors
        or (parsed.scheme == "http" and hostname in {"localhost", "127.0.0.1"})
    ):
        return candidate
    return None


def _render_oauth_response(
    status: str,
    title: str,
    message: str,
    agent_id: str = "",
    replaced_agent: bool = False,
    is_browser: bool = True,
    http_status: int = 200,
    frontend_base_override: Optional[str] = None,
):
    if not is_browser:
        if status == "connected":
            return {
                "status": "connected",
                "message": message,
                "agent_id": agent_id,
                "replaced_agent": replaced_agent,
            }
        raise HTTPException(
            status_code=http_status,
            detail=message,
        )

    frontend_base = (frontend_base_override or getattr(settings, "FRONTEND_URL", "http://localhost:5173")).rstrip("/")
    parsed_frontend = urlsplit(frontend_base)
    frontend_origin = (
        f"{parsed_frontend.scheme}://{parsed_frontend.netloc}"
        if parsed_frontend.scheme and parsed_frontend.netloc
        else "http://localhost:5173"
    )
    if status == "connected":
        redirect_url = f"{frontend_base}/catalog?teams_connected=true&agent_id={quote_plus(agent_id)}"
        badge_class = "success"
        icon_svg = """<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>"""
    else:
        redirect_url = f"{frontend_base}/catalog?teams_error={quote_plus(message)}"
        badge_class = "error"
        icon_svg = """<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>"""

    safe_title = escape(title, quote=True)
    safe_message = escape(message, quote=True)
    safe_redirect_href = escape(redirect_url, quote=True)
    payload_json = _safe_json_for_script({
        "status": status,
        "message": message,
        "agent_id": agent_id,
        "replaced_agent": replaced_agent,
    })
    redirect_url_js = _safe_json_for_script(redirect_url)
    target_origin_js = _safe_json_for_script(frontend_origin)

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{safe_title} — Nova</title>
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 24px;
      background: #f8fafc;
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }}
    .card {{
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 40px 32px;
      max-width: 440px;
      width: 100%;
      text-align: center;
      box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.06);
    }}
    .icon-box {{
      width: 60px;
      height: 60px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 20px auto;
    }}
    .icon-box.success {{ background: #dcfce7; }}
    .icon-box.error {{ background: #fee2e2; }}
    h1 {{ font-size: 20px; font-weight: 700; margin: 0 0 10px 0; color: #0f172a; }}
    p {{ font-size: 14px; line-height: 1.5; color: #64748b; margin: 0 0 24px 0; }}
    .btn {{
      display: inline-block;
      width: 100%;
      background: #4f46e5;
      color: #ffffff;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      padding: 12px 20px;
      border-radius: 12px;
      transition: background 0.15s ease;
    }}
    .btn:hover {{ background: #4338ca; }}
    .timer-note {{
      font-size: 12px;
      color: #94a3b8;
      margin-top: 14px;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div class="icon-box {badge_class}">
      {icon_svg}
    </div>
    <h1>{safe_title}</h1>
    <p>{safe_message}</p>
    <a href="{safe_redirect_href}" class="btn" id="action-btn">Return to Nova</a>
    <div class="timer-note" id="timer-note">Closing window automatically...</div>
  </div>

  <script>
    (function() {{
      const payload = {payload_json};
      const redirectUrl = {redirect_url_js};
      const targetOrigin = {target_origin_js};
      const hasOpener = window.opener && !window.opener.closed;

      if (hasOpener) {{
        try {{
          window.opener.postMessage({{
            type: "TEAMS_OAUTH_RESULT",
            ...payload
          }}, targetOrigin);
        }} catch (e) {{
          console.error("Failed to notify opener window:", e);
        }}
        setTimeout(function() {{
          window.close();
        }}, 1200);
      }} else {{
        const note = document.getElementById("timer-note");
        if (note) note.textContent = "Redirecting back to Nova...";
        setTimeout(function() {{
          window.location.href = redirectUrl;
        }}, 2000);
      }}
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(content=html, status_code=http_status)


@router.get("/login/{agent_id}")
async def microsoft_login(
    agent_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Start Microsoft OAuth for an owned custom agent."""

    try:
        agent = await get_accessible_agent(
            agent_id,
            current_user["_id"],
            include_inactive_owner=True,
        )

        if agent.get("agent_kind") != "custom":
            raise HTTPException(
                status_code=400,
                detail="Teams integration is available only for custom agents.",
            )

        authorization_url = await create_oauth_flow(
            current_user["_id"],
            agent_id,
            frontend_origin=resolve_allowed_frontend_origin(request),
        )

        return {"authorization_url": authorization_url}

    except HTTPException:
        raise
    except Exception:
        logger.exception("Could not start Microsoft OAuth")
        raise HTTPException(
            status_code=500,
            detail="Could not start Microsoft sign-in.",
        )


@router.get("/callback")
async def microsoft_callback(
    request: Request,
    code: str = Query(None),
    state: str = Query(None),
    error: str = Query(None),
    error_description: str = Query(None),
):
    """Complete Microsoft OAuth and link the identity to Nova."""
    is_browser = _is_browser_request(request)

    if error:
        logger.warning("Microsoft OAuth returned an error: %s (%s)", error, error_description)
        return _render_oauth_response(
            status="error",
            title="Connection Cancelled",
            message="Microsoft sign-in was cancelled or unsuccessful.",
            is_browser=is_browser,
            http_status=400,
        )

    if not code or not state:
        return _render_oauth_response(
            status="error",
            title="Invalid Request",
            message="Missing required OAuth response parameters.",
            is_browser=is_browser,
            http_status=400,
        )

    frontend_origin = None
    try:
        identity = await complete_oauth_flow({
            "code": code,
            "state": state,
        })
        frontend_origin = identity.get("frontend_origin")

        db = get_db()

        user_id = identity["user_id"]
        agent_id = identity["agent_id"]

        agent = await get_accessible_agent(
            agent_id,
            user_id,
            include_inactive_owner=True,
        )

        if agent.get("agent_kind") != "custom":
            return _render_oauth_response(
                status="error",
                title="Invalid Agent",
                message="Teams integration is available only for custom agents.",
                is_browser=is_browser,
                http_status=400,
                frontend_base_override=frontend_origin,
            )

        # Prevent one Microsoft identity from being linked
        # to multiple Nova accounts.
        existing_user = await db["users"].find_one({
            "microsoft_identity.oid": identity["oid"],
            "_id": {"$ne": ObjectId(user_id)},
        })

        if existing_user:
            return _render_oauth_response(
                status="error",
                title="Account Already Linked",
                message="This Microsoft account is already linked to another Nova account.",
                is_browser=is_browser,
                http_status=409,
                frontend_base_override=frontend_origin,
            )

        # Save the Microsoft identity against the Nova user.
        user_result = await db["users"].update_one(
            {"_id": ObjectId(user_id)},
            {
                "$set": {
                    "microsoft_identity.oid": identity["oid"],
                    "microsoft_identity.tenant_id": identity["tid"],
                    "microsoft_identity.email": identity.get("email"),
                    "microsoft_identity.name": identity.get("name"),
                }
            },
        )

        if user_result.matched_count != 1:
            return _render_oauth_response(
                status="error",
                title="User Not Found",
                message="Nova user not found.",
                is_browser=is_browser,
                http_status=404,
                frontend_base_override=frontend_origin,
            )

        # Activate the selected agent's Teams deployment.
        # This also handles replacement of an existing deployment
        # when the user has explicitly confirmed it.
        deployment_result = await activate_deployment(
            agent=agent,
            tenant_id=identity["tid"],
            owner_aad_object_id=identity["oid"],
            replace_existing=identity.get("replace_existing", False),
        )

        logger.info(
            "Microsoft identity linked to Nova agent %s",
            agent_id,
        )

        return _render_oauth_response(
            status="connected",
            title="Connected to Microsoft Teams",
            message="Microsoft account successfully linked to Nova.",
            agent_id=agent_id,
            replaced_agent=deployment_result.get("replaced_agent", False),
            is_browser=is_browser,
            http_status=200,
            frontend_base_override=frontend_origin,
        )

    except HTTPException as exc:
        logger.warning("HTTPException in Microsoft OAuth callback: %s", exc.detail)
        return _render_oauth_response(
            status="error",
            title="Connection Failed",
            message=str(exc.detail),
            is_browser=is_browser,
            http_status=exc.status_code,
            frontend_base_override=frontend_origin,
        )
    except ValueError as exc:
        logger.warning("ValueError in Microsoft OAuth callback: %s", exc)
        return _render_oauth_response(
            status="error",
            title="Connection Failed",
            message=str(exc),
            is_browser=is_browser,
            http_status=400,
            frontend_base_override=frontend_origin,
        )
    except Exception as exc:
        logger.exception("Microsoft OAuth callback failed: %s", exc)
        return _render_oauth_response(
            status="error",
            title="Connection Failed",
            message="Microsoft account linking failed. Please try again.",
            is_browser=is_browser,
            http_status=500,
            frontend_base_override=frontend_origin,
        )
