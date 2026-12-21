"""
agents/sql_agent/router.py
SQL Intelligence agent endpoints.
"""
import os
import uuid
from pathlib import Path
from typing import Optional, List, Dict, Any

from fastapi import APIRouter, HTTPException, Depends, File, UploadFile, Form
from pydantic import BaseModel

import logging
from nova.prebuilt_agents.sql_agent.utils import (
    ingest_to_duckdb,
    process_sql_chat,
    register_duckdb_mapping,
    sanitize_db_name,
    sanitize_table_name,
    sanitize_user_id,
)
from nova.files.validation import UploadPolicy, read_upload_with_limit, PREBUILT_DATA_MAX_BYTES
from nova.files.normalizer import InputNormalizer
from nova.auth.dependencies import get_current_user
from nova.auth.quota import check_daily_quota
from nova.security.guardrails import verify_prompt_safety

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sql-agent", tags=["SQL Intelligence"])
_SQL_UPLOAD_POLICY = UploadPolicy({".csv", ".xlsx", ".xls"}, PREBUILT_DATA_MAX_BYTES, "SQL data file")


class SqlQueryRequest(BaseModel):
    query: str
    database: str
    visibility: str = "local"


class SqlQueryResponse(BaseModel):
    bot_answer: str
    sql: Optional[str] = None
    data: Optional[List[Dict[str, Any]]] = None
    sources: List[str] = []


@router.post("/upload")
async def sql_agent_upload(
    file: UploadFile = File(...),
    db_name: str = Form(...),
    table_name: Optional[str] = Form(None),
    user=Depends(get_current_user)
):
    """Upload and ingest data into a user-scoped DuckDB database."""
    file_path: Optional[Path] = None
    try:
        user_id = str(user["_id"])
        safe_user = sanitize_user_id(user_id)
        safe_db = sanitize_db_name(db_name)

        safe_filename = InputNormalizer.safe_filename(file.filename or "upload.csv")
        content = await read_upload_with_limit(file, _SQL_UPLOAD_POLICY)
        effective_table = sanitize_table_name(table_name or Path(safe_filename).stem)

        # 1. Create temporary directory for the upload
        temp_dir = (Path("uploads") / "sql" / safe_user).resolve()
        temp_dir.mkdir(parents=True, exist_ok=True)
        candidate_path = (temp_dir / f"{uuid.uuid4().hex}_{safe_filename}").resolve()
        if os.path.commonpath([str(temp_dir), str(candidate_path)]) != str(temp_dir):
            raise HTTPException(status_code=400, detail="Invalid upload filename")
        file_path = candidate_path

        # 2. Save validated file bytes
        with open(file_path, "wb") as buffer:
            buffer.write(content)

        # 3. Ingest into user-scoped DuckDB
        success = ingest_to_duckdb(str(file_path), safe_db, effective_table, user_id=user_id)
        if not success:
            raise HTTPException(status_code=500, detail="DuckDB ingestion failed")

        # 4. Register mapping in MongoDB
        await register_duckdb_mapping(user_id, safe_db, effective_table)

        return {
            "status": "success",
            "message": "Data ingested successfully",
            "database": safe_db,
            "table": effective_table,
        }

    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"SQL Upload failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="DuckDB ingestion failed")
    finally:
        if file_path is not None and os.path.exists(file_path):
            os.remove(file_path)


@router.post("/query", response_model=SqlQueryResponse, dependencies=[Depends(check_daily_quota)])
async def sql_agent_query(request: SqlQueryRequest, user=Depends(get_current_user)):
    """Query ingested SQL data."""
    try:
        verify_prompt_safety(request.query)
        user_id = str(user["_id"])
        safe_db = sanitize_db_name(request.database)

        # Build credential for engine
        cred = {
            "user_id": user_id,
            "db_name": safe_db,
            "db_type": "duckdb",
        }

        result = process_sql_chat(request.query, cred)
        return SqlQueryResponse(
            bot_answer=result.get("bot_answer", "Error processing query"),
            sql=result.get("sql"),
            data=result.get("data"),
            sources=[],
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"SQL Query failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="SQL query failed")
