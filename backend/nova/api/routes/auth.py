"""
routers/auth.py
Authentication endpoints.
"""
from fastapi import APIRouter, HTTPException, status, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field
from bson import ObjectId
from nova.auth.token_revocation import revoke_token
import jwt
from nova.settings import settings
from nova.auth.avatar import AvatarUpdate
from nova.auth.schemas import (
    UserCreate,
    UserLogin,
    TokenResponse,
    RefreshTokenRequest,
    UserResponse,
    MessageResponse,
)
from nova.auth.service import (
    authenticate_user,
    refresh_access_token,
    register_user,
    hash_password,
    verify_password,
    request_password_reset,
    reset_password,
)
from nova.storage.storage_service import calculate_user_storage
from nova.auth.rate_limiter import enforce_rate_limit, get_client_ip
from nova.auth.quota import get_daily_file_quota_status, get_daily_quota_status
from nova.storage.mongo import get_users_collection
from nova.auth.dependencies import get_current_user
from nova.observability.logger import get_logger

from pydantic import BaseModel, Field

from nova.auth.service import request_password_reset, reset_password

logger = get_logger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class AuthChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=8, max_length=72)


@router.get("/usage")
async def get_usage(current_user: dict = Depends(get_current_user)):
    """Return the user's storage, daily query, and daily file upload usage."""
    usage_bytes = current_user.get("storage_used_bytes", 0)
    limit_bytes = current_user.get("storage_limit_bytes", 500 * 1024 * 1024)
    daily_quota = await get_daily_quota_status(current_user)
    daily_file_quota = await get_daily_file_quota_status(current_user)
    return {
        "usage_bytes": usage_bytes,
        "limit_bytes": limit_bytes,
        "limit_mb": limit_bytes // (1024 * 1024),
        "daily_queries": {
            "allowed": daily_quota.allowed,
            "used": daily_quota.used,
            "limit": daily_quota.limit,
            "remaining": daily_quota.remaining,
            "reset_seconds": daily_quota.reset_seconds,
            "resets_at": daily_quota.reset_time_iso,
            "is_exempt": daily_quota.is_exempt,
        },
        "daily_files": {
            "allowed": daily_file_quota.allowed,
            "used": daily_file_quota.used,
            "limit": daily_file_quota.limit,
            "remaining": daily_file_quota.remaining,
            "reset_seconds": daily_file_quota.reset_seconds,
            "resets_at": daily_file_quota.reset_time_iso,
            "is_exempt": daily_file_quota.is_exempt,
        },
    }


@router.post("/sync-storage")
async def sync_storage(current_user: dict = Depends(get_current_user)):
    """Force recalculate user's storage usage (Blobs + JSON)."""
    try:
        total_bytes = await calculate_user_storage(current_user["_id"])
        return {"status": "success", "total_bytes": total_bytes}
    except Exception as e:
        logger.error(f"Storage sync failed for {current_user['_id']}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/login", response_model=TokenResponse)
async def login(data: UserLogin, request: Request, response: Response):
    """Authenticate user and return access + refresh tokens."""
    client_ip = get_client_ip(request)
    normalized_email = data.email.strip().lower()

    # Rate limit by client IP to prevent brute-force spraying
    enforce_rate_limit(
        key=f"auth:login:ip:{client_ip}",
        limit=settings.RATE_LIMIT_LOGIN_IP_PER_MINUTE,
        window_seconds=60,
        detail="Too many login attempts from this IP. Please try again later.",
        response=response,
    )
    # Rate limit by targeted email to prevent single-account credential stuffing
    enforce_rate_limit(
        key=f"auth:login:email:{normalized_email}",
        limit=settings.RATE_LIMIT_LOGIN_EMAIL_PER_MINUTE,
        window_seconds=60,
        detail="Too many login attempts for this account. Please try again later.",
        response=response,
    )

    logger.info(f"Login attempt for email: {data.email}")
    try:
        result = await authenticate_user(email=data.email, password=data.password)
        logger.info(f"Login successful for email: {data.email}")
        return TokenResponse(
            access_token=result["access_token"],
            refresh_token=result["refresh_token"],
        )
    except ValueError as e:
        logger.warning(f"Login failed (Value Error): {str(e)}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))
    except Exception as e:
        logger.error(f"Login failed for {data.email}: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication failed. Please try again later.",
        )


@router.post("/refresh")
async def refresh(data: RefreshTokenRequest, request: Request, response: Response):
    """Get a new access token using a valid refresh token."""
    client_ip = get_client_ip(request)
    enforce_rate_limit(
        key=f"auth:refresh:ip:{client_ip}",
        limit=settings.RATE_LIMIT_REFRESH_PER_MINUTE,
        window_seconds=60,
        detail="Too many token refresh attempts. Please try again later.",
        response=response,
    )
    try:
        result = await refresh_access_token(data.refresh_token)
        logger.info("Token refresh successful")
        return result
    except ValueError as e:
        logger.warning(f"Token refresh failed: {str(e)}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))
    except Exception as e:
        logger.error(f"Token refresh error: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Token refresh failed. Please try again later.",
        )


@router.post("/logout")
async def logout(
    data: RefreshTokenRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Log out the current session by revoking its access and refresh tokens."""

    # Get the already-validated access token payload
    access_payload = request.state.jwt_payload

    # Validate the refresh token
    try:
        refresh_payload = jwt.decode(
            data.refresh_token,
            settings.JWT_REFRESH_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
            options={
                "require": ["exp", "sub", "jti", "token_version"]
            },
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token",
        )

    # Ensure both tokens belong to the same user and session version
    if (
        refresh_payload.get("type") != "refresh"
        or refresh_payload.get("sub") != access_payload.get("sub")
        or refresh_payload.get("token_version")
        != access_payload.get("token_version")
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token does not match the current session",
        )

    # Revoke both tokens
    await revoke_token(
        access_payload["jti"],
        current_user["_id"],
        access_payload["exp"],
    )

    await revoke_token(
        refresh_payload["jti"],
        current_user["_id"],
        refresh_payload["exp"],
    )

    return MessageResponse(message="Logged out successfully")

@router.post("/logout-all")
async def logout_all(
    current_user: dict = Depends(get_current_user),
):
    """Log out all sessions belonging to the current user."""

    users = get_users_collection()

    await users.update_one(
        {"_id": ObjectId(current_user["_id"])},
        {"$inc": {"token_version": 1}},
    )

    return MessageResponse(
        message="Logged out from all devices successfully"
    )

@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    """Return the authenticated user's profile."""
    daily_quota = await get_daily_quota_status(current_user)
    return UserResponse(
        id=current_user["_id"],
        name=current_user["name"],
        email=current_user["email"],
        created_at=current_user.get("created_at", ""),
        hit_counts=current_user.get("hit_counts", {}),
        agent_hits=current_user.get("agent_hits", {}),
        storage_used_bytes=current_user.get("storage_used_bytes", 0),
        storage_limit_bytes=current_user.get("storage_limit_bytes", 500 * 1024 * 1024),
        is_admin=bool(current_user.get("is_admin", False)),
        roles=list(current_user.get("roles", []) or []),
        avatar=current_user.get("avatar") if isinstance(current_user.get("avatar"), dict) else None,
        daily_queries={
            "allowed": daily_quota.allowed,
            "used": daily_quota.used,
            "limit": daily_quota.limit,
            "remaining": daily_quota.remaining,
            "reset_seconds": daily_quota.reset_seconds,
            "resets_at": daily_quota.reset_time_iso,
            "is_exempt": daily_quota.is_exempt,
        },
    )


@router.put("/me/avatar")
async def update_my_avatar(body: AvatarUpdate, current_user: dict = Depends(get_current_user)):
    """Save the caller's avatar choice so it follows them to every browser."""
    avatar = body.avatar.model_dump()
    result = await get_users_collection().update_one(
        {"_id": ObjectId(current_user["_id"])}, {"$set": {"avatar": avatar}}
    )
    if result.matched_count != 1:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return {"avatar": avatar}


@router.post("/register")
async def register(data: UserCreate, request: Request, response: Response):
    """Register a new user."""
    client_ip = get_client_ip(request)
    enforce_rate_limit(
        key=f"auth:register:ip:{client_ip}",
        limit=settings.RATE_LIMIT_REGISTER_PER_MINUTE,
        window_seconds=60,
        detail="Too many registration attempts. Please try again later.",
        response=response,
    )

    logger.info(f"Registration attempt for email: {data.email}")
    try:
        user = await register_user(name=data.name, email=data.email, password=data.password)
        logger.info(f"Registration successful for email: {data.email}")
        return MessageResponse(message="Registration successful")
    except ValueError as e:
        logger.warning(f"Registration failed: {str(e)}")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        logger.error(f"Registration error: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Registration failed. Please try again later.",
        )


@router.post("/change-password")
async def change_password(
    data: AuthChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: dict = Depends(get_current_user),
):
    """Change the current user's password."""
    user_id = str(current_user["_id"])
    enforce_rate_limit(
        key=f"auth:change_pw:user:{user_id}",
        limit=settings.RATE_LIMIT_CHANGE_PASSWORD_PER_MINUTE,
        window_seconds=60,
        detail="Too many password change attempts. Please try again later.",
        response=response,
    )

    if not verify_password(data.current_password, current_user["password"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )
    users = get_users_collection()
    new_hash = hash_password(data.new_password)
    await users.update_one(
        {"_id": ObjectId(current_user["_id"])},
        {
            "$set": {"password": new_hash},
            "$inc": {"token_version": 1},
        },
    )
    return MessageResponse(message="Password changed successfully")

class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=500)
    new_password: str = Field(min_length=8, max_length=72)

@router.post("/forgot-password")
async def forgot_password(data: ForgotPasswordRequest, request: Request, response: Response):
    client_ip = get_client_ip(request)
    normalized_email = data.email.strip().lower()

    # Rate limit by IP
    enforce_rate_limit(
        key=f"auth:forgot_pw:ip:{client_ip}",
        limit=settings.RATE_LIMIT_FORGOT_PASSWORD_PER_MINUTE,
        window_seconds=60,
        detail="Too many password reset requests from this IP. Please try again later.",
        response=response,
    )
    # Rate limit by target email
    enforce_rate_limit(
        key=f"auth:forgot_pw:email:{normalized_email}",
        limit=settings.RATE_LIMIT_FORGOT_PASSWORD_PER_MINUTE,
        window_seconds=60,
        detail="Too many password reset requests for this email. Please try again later.",
        response=response,
    )

    try:
        await request_password_reset(data.email)
    except Exception as e:
        logger.exception("Forgot-password request could not be completed")

    return {
        "message": (
            "If an account exists for that email, "
            "a password-reset link will be sent."
        )
    }

@router.post("/reset-password")
async def reset_password_route(data: ResetPasswordRequest, request: Request, response: Response):
    """Set a new password using a valid reset token."""
    client_ip = get_client_ip(request)
    enforce_rate_limit(
        key=f"auth:reset_pw:ip:{client_ip}",
        limit=settings.RATE_LIMIT_RESET_PASSWORD_PER_MINUTE,
        window_seconds=60,
        detail="Too many password reset attempts. Please try again later.",
        response=response,
    )

    try:
        await reset_password(data.token, data.new_password)
        return {"message": "Password reset successfully."}
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )
