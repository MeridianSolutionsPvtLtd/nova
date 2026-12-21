"""
routers/content_safety.py
Content safety analysis endpoint.
"""
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel

from nova.security.content_safety import analyze_text_safety, analyze_shield_prompt
from nova.secrets.key_vault import get_user_credentials
from nova.auth.quota import check_daily_quota
from nova.storage.usage_counter import increment_hit_count
from nova.auth.dependencies import get_current_user
from nova.observability.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(
    prefix="/api/content_safety",
    tags=["Content Safety"]
)


class ContentSafetyRequest(BaseModel):
    text: str


@router.post("/analyze", dependencies=[Depends(check_daily_quota)])
async def safety_analysis(request: ContentSafetyRequest, current_user: dict = Depends(get_current_user)):
    logger.info(f"Content safety analysis requested by user {current_user['_id']}")
    try:
        await increment_hit_count(current_user["_id"], "content_safety")

        creds = await get_user_credentials(current_user["_id"], [
            "AZURE_CONTENT_SAFETY_ENDPOINT", "AZURE_CONTENT_SAFETY_API_KEY"
        ])

        result = analyze_text_safety(request.text, credentials=creds)
        return {"result": result, "status": "success"}
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Content safety analysis failed: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(status_code=500, detail=str(e))


class ShieldPromptRequest(BaseModel):
    user_prompt: str
    documents: Optional[List[str]] = None


@router.post("/shield-prompt", dependencies=[Depends(check_daily_quota)])
async def shield_prompt_endpoint(request: ShieldPromptRequest, current_user: dict = Depends(get_current_user)):
    """Evaluate a user prompt and optional documents for direct or indirect prompt injection."""
    logger.info(f"Prompt shield analysis requested by user {current_user['_id']}")
    try:
        await increment_hit_count(current_user["_id"], "content_safety")

        creds = await get_user_credentials(current_user["_id"], [
            "AZURE_CONTENT_SAFETY_ENDPOINT", "AZURE_CONTENT_SAFETY_API_KEY"
        ])

        result = analyze_shield_prompt(
            user_prompt=request.user_prompt,
            documents=request.documents,
            credentials=creds,
        )
        return {"result": result, "status": "success"}
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Prompt shield analysis failed: {str(e)}", exc_info=True, extra={"status_code": 500})
        raise HTTPException(status_code=500, detail=str(e))
