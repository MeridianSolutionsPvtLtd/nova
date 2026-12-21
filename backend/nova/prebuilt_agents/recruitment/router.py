"""
agents/recruitment/router.py
Recruitment agent endpoints.
"""
import os
import shutil
import tempfile
import uuid
from io import BytesIO
from typing import List

from fastapi import APIRouter, HTTPException, Depends, File, UploadFile, Form
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from nova.prebuilt_agents.recruitment.service import (
    extract_text_from_bytes,
    generate_jd,
    analyze_single_resume,
    analyze_batch_resumes,
    create_excel_report,
)
from nova.files.validation import prebuilt_agent_upload_policy, read_upload_with_limit
from nova.files.normalizer import InputNormalizer
from nova.storage.blob import upload_user_file
from nova.auth.quota import check_daily_quota
from nova.storage.usage_counter import increment_hit_count
from nova.auth.dependencies import get_current_user
from nova.observability.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/api/recruitment", tags=["recruitment"])


@router.post("/generate-jd", dependencies=[Depends(check_daily_quota)])
async def recruitment_generate_jd(role: str = Form(...), user=Depends(get_current_user)):
    """Generate a job description."""
    try:
        jd = await generate_jd(role)
        return {"success": True, "role": role, "jobDescription": jd}
    except HTTPException as he:
        raise he
    except Exception as e:
        logger.error(f"JD generation failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate JD")


@router.post("/analyze/single", dependencies=[Depends(check_daily_quota)])
async def recruitment_analyze_single(
    file: UploadFile = File(...),
    jd_text: str = Form(...),
    user=Depends(get_current_user)
):
    """Analyze a single resume."""
    policy = prebuilt_agent_upload_policy("recruitment")
    content = await read_upload_with_limit(file, policy)
    safe_filename = InputNormalizer.safe_filename(file.filename or "resume.pdf")

    try:
        # 1. Upload to Blob Storage and update storage tracking
        upload_copy = UploadFile(filename=safe_filename, file=BytesIO(content), headers=file.headers)
        blob_info = await upload_user_file(user["_id"], upload_copy)

        # 2. Extract text from the content (using the bytes from blob_info)
        resume_text = extract_text_from_bytes(blob_info["content"], safe_filename)
        if not resume_text:
            raise HTTPException(status_code=400, detail="Could not extract text from PDF")

        result = await analyze_single_resume(resume_text, jd_text)

        # Update user stats
        token_count = result.get("token_usage", {}).get("total_tokens", 0)
        await increment_hit_count(user["_id"], "recruitment", target_field="agent_hits", tokens=token_count)

        return result

    except HTTPException as he:
        raise he
    except Exception as e:
        logger.error(f"Single analysis failed: {e}")
        raise HTTPException(status_code=500, detail="Single resume analysis failed")


@router.post("/analyze/batch", dependencies=[Depends(check_daily_quota)])
async def recruitment_analyze_batch(
    files: List[UploadFile] = File(...),
    jd_text: str = Form(...),
    user=Depends(get_current_user)
):
    """Analyze multiple resumes and return an Excel report."""
    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 files allowed for batch processing")

    policy = prebuilt_agent_upload_policy("recruitment")
    temp_dir = os.path.realpath(tempfile.mkdtemp())
    file_paths = []
    cleanup_on_exit = True

    try:
        for file in files:
            if not (file.filename or "").lower().endswith('.pdf'):
                continue

            content = await read_upload_with_limit(file, policy)
            safe_filename = InputNormalizer.safe_filename(file.filename or "resume.pdf")

            # Upload to Blob Storage and update storage tracking
            upload_copy = UploadFile(filename=safe_filename, file=BytesIO(content), headers=file.headers)
            blob_info = await upload_user_file(user["_id"], upload_copy)

            # Save to temp using server-controlled UUID prefix and containment check
            path = os.path.realpath(os.path.join(temp_dir, f"{uuid.uuid4().hex}_{safe_filename}"))
            if os.path.commonpath([temp_dir, path]) != temp_dir:
                raise HTTPException(status_code=400, detail="Invalid upload filename")
            with open(path, "wb") as f:
                f.write(blob_info["content"])
            file_paths.append(path)

        if not file_paths:
            raise HTTPException(status_code=400, detail="No valid PDF files uploaded")

        results = await analyze_batch_resumes(file_paths, jd_text)

        # Generate Excel in the isolated temp dir
        report_filename = "resume_analysis_report.xlsx"
        report_path = os.path.join(temp_dir, report_filename)
        create_excel_report(results, report_path)

        # Update user stats (sum tokens)
        total_tokens = sum(r.get("token_usage", {}).get("total_tokens", 0) for r in results if "token_usage" in r)
        await increment_hit_count(user["_id"], "recruitment", target_field="agent_hits", tokens=total_tokens)

        cleanup_on_exit = False
        return FileResponse(
            report_path,
            filename=report_filename,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            background=BackgroundTask(shutil.rmtree, temp_dir, True),
        )

    except HTTPException as he:
        raise he
    except Exception as e:
        logger.error(f"Batch analysis failed: {e}")
        raise HTTPException(status_code=500, detail="Batch resume analysis failed")
    finally:
        if cleanup_on_exit:
            shutil.rmtree(temp_dir, ignore_errors=True)
