"""
routers/openai.py
OpenAI chat completion endpoint.
"""
from typing import Optional, List

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel

from nova.llm.openai_service import generate_chat_completion
from nova.secrets.key_vault import get_user_credentials
from nova.auth.rate_limiter import AuthenticatedRateLimiter
from nova.auth.quota import check_daily_quota
from nova.security.guardrails import verify_prompt_safety
from nova.settings import settings
from nova.storage.usage_counter import increment_hit_count
from nova.auth.dependencies import get_current_user
from nova.observability.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(
    prefix="/api/openai",
    tags=["OpenAI"]
)


class OpenAIMessage(BaseModel):
    role: str
    content: str
    images: Optional[List[str]] = None


class OpenAIChatRequest(BaseModel):
    messages: List[OpenAIMessage]
    model: Optional[str] = None


class OpenAIChatResponse(BaseModel):
    response: str
    status: str = "success"


@router.post(
    "/chat",
    response_model=OpenAIChatResponse,
    dependencies=[
        Depends(
            AuthenticatedRateLimiter(
                limit=settings.RATE_LIMIT_AI_SERVICE_PER_MINUTE,
                window_seconds=60,
                scope="openai_chat",
            )
        ),
        Depends(check_daily_quota),
    ],
)
async def chat_completion(request: OpenAIChatRequest, current_user: dict = Depends(get_current_user)):
    logger.info("Chat completion requested", extra={"user_id": current_user["_id"]})
    try:
        # Validate the latest user message against prompt injection
        latest_user_content = next(
            (msg.content for msg in reversed(request.messages) if msg.role == "user" and msg.content),
            None
        )
        if latest_user_content:
            verify_prompt_safety(latest_user_content)

        # Get per-user credentials (falls back to .env defaults)
        creds = await get_user_credentials(current_user["_id"], [
            "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT_NAME"
        ])

        # Convert Pydantic models to dicts for the OpenAI client
        messages_data = []
        for msg in request.messages:
            m_dict = {"role": msg.role, "content": msg.content}
            if msg.images:
                m_dict["images"] = msg.images
            messages_data.append(m_dict)

        # Call generate_chat_completion service directly
        response_content, usage = await generate_chat_completion(
            messages=messages_data,
            model=request.model,
            credentials=creds
        )

        # Track usage with tokens
        token_count = usage.total_tokens if usage else 0
        await increment_hit_count(current_user["_id"], "openai", tokens=token_count)

        return OpenAIChatResponse(response=response_content)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Chat completion failed: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(status_code=500, detail=str(e))
