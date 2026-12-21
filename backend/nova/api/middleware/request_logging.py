import re
import time
import uuid
import jwt
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from nova.observability.logger import get_logger, request_id_ctx, user_id_ctx
from nova.settings import settings

logger = get_logger("middleware")

_PUB_TOKEN_PATH_RE = re.compile(
    r"(/api/public/agents/)(?!profile|sessions|run|threads|\[REDACTED_PUB_TOKEN\])([A-Za-z0-9_.-]+)",
    re.IGNORECASE,
)


def sanitize_url_path(path: str) -> str:
    """Redacts raw publication tokens from request paths to prevent token leakage in logs."""
    if not path:
        return ""
    if "/api/public/agents/" in path:
        return _PUB_TOKEN_PATH_RE.sub(r"\1[REDACTED_PUB_TOKEN]", path)
    return path


class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        start_time = time.time()
        safe_path = sanitize_url_path(request.url.path)
        
        # Generate Request ID
        request_id = str(uuid.uuid4())
        request_id_ctx.set(request_id)
        
        # Extract User ID
        user_id = "unauthenticated"
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
            try:
                # Optimistic decoding
                payload = jwt.decode(token, options={"verify_signature": False})
                if "sub" in payload:
                    user_id = payload["sub"]
            except Exception:
                pass 
        
        user_id_ctx.set(user_id)
        
        # Log Request Start with sanitized path
        logger.info(
            f"Incoming request: {request.method} {safe_path}",
            extra={"status_code": 0} 
        )

        try:
            response = await call_next(request)
            
            # Log Request specific info with sanitized path
            extra = {
                "status_code": response.status_code,
            }
            logger.info(
                f"Request completed: {request.method} {safe_path} - Time: {time.time() - start_time:.4f}s",
                extra=extra
            )
            return response
            
        except Exception as e:
            logger.error(
                f"Request failed ({safe_path}): {str(e)}",
                exc_info=True,
                extra={"status_code": 500}
            )
            raise e
