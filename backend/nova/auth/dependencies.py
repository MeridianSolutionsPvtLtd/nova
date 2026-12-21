import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from bson import ObjectId
from nova.settings import settings
from nova.storage.mongo import get_users_collection
from bson.errors import InvalidId
from nova.auth.token_revocation import is_token_revoked
from fastapi import Depends, HTTPException, status
from starlette.requests import HTTPConnection
security = HTTPBearer()


async def get_current_user(
    request: HTTPConnection,  # a Request on HTTP routes, the WebSocket on socket routes
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    """
    Validate JWT, check token revocation, and return authenticated user.
    """

    token = credentials.credentials

    # 1. Validate JWT
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
            options={
                "require": ["exp", "sub", "jti", "token_version"]
            },
        )

    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Access token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid access token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 2. Check token type
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type",
        )

    user_id = payload.get("sub")
    jti = payload.get("jti")
    token_version = payload.get("token_version")

    # 3. Validate required claims
    if (
        not isinstance(user_id, str)
        or not user_id
        or not isinstance(jti, str)
        or not jti
        or type(token_version) is not int
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )

    # 4. Check whether this specific token has been revoked
    try:
        if await is_token_revoked(jti):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Access token has been revoked",
                headers={"WWW-Authenticate": "Bearer"},
            )

    except HTTPException:
        raise

    except Exception:
        # Fail closed if MongoDB cannot verify revocation status
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service temporarily unavailable",
        )

    # 5. Validate user ID
    try:
        object_id = ObjectId(user_id)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )

    # 6. Fetch user from MongoDB
    users = get_users_collection()
    user = await users.find_one({"_id": object_id})

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    # 7. Compare token version with the current user version
    current_version = user.get("token_version", 1)

    if token_version != current_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 8. Store validated JWT payload for the logout endpoint
    request.state.jwt_payload = payload

    # Convert ObjectId to string for convenience
    user["_id"] = str(user["_id"])

    # Preserve existing user logging context
    from nova.observability.logger import user_id_ctx
    user_id_ctx.set(user["_id"])

    return user

async def get_capability_admin(
    current_user: dict = Depends(get_current_user),
) -> dict:
    """Authorize Capability Catalog management through one migration boundary.

    The product currently has no finalized RBAC model, so authenticated mode
    intentionally delegates management to the existing JWT boundary.  The
    admin mode is retained for a configuration-only migration to RBAC later.
    """

    if settings.CAPABILITY_MANAGEMENT_ACCESS == "authenticated":
        return current_user

    roles = current_user.get("roles") or []
    if isinstance(roles, str):
        roles = [roles]
    normalized_roles = {
        str(role).strip().lower() for role in roles if str(role).strip()
    }
    if not current_user.get("is_admin") and not normalized_roles.intersection(
        {"capability_admin", "platform_admin"}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Capability administrator role is required",
        )
    return current_user

