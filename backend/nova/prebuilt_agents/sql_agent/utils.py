import os
import re
import logging
import shutil
import pandas as pd
import duckdb
from typing import Dict, List, Any, Optional, Tuple
from datetime import datetime
from pathlib import Path

# Existing backend imports
from nova.storage.mongo import get_db
from nova.auth.dependencies import get_current_user

# Internal imports
from nova.prebuilt_agents.sql_agent.engine import ChatWithDatabase

logger = logging.getLogger(__name__)

# Global cache for engines (one per user + database)
_engine_cache = {}
_DB_ROOT = Path("databases").resolve()
_DB_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
_TABLE_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")


def sanitize_user_id(user_id: Optional[str]) -> str:
    raw = str(user_id or "").strip()
    safe = re.sub(r"[^A-Za-z0-9_-]", "_", raw)
    if not safe:
        raise ValueError("Authenticated user ID is required")
    return safe[:64]


def sanitize_db_name(db_name: Optional[str]) -> str:
    raw = str(db_name or "").strip()
    if raw.lower().endswith(".db"):
        raw = raw[:-3]
    if not raw or ".." in raw or "/" in raw or "\\" in raw or not _DB_NAME_RE.fullmatch(raw):
        raise ValueError("Invalid database name")
    return raw


def sanitize_table_name(table_name: Optional[str]) -> str:
    normalized = re.sub(r"[\s-]+", "_", str(table_name or "").strip()).lower()
    if not normalized or not _TABLE_NAME_RE.fullmatch(normalized):
        raise ValueError("Invalid table name")
    return normalized


def resolve_user_db_path(user_id: str, db_name: str, *, create_dir: bool = False) -> Path:
    safe_user = sanitize_user_id(user_id)
    safe_db = sanitize_db_name(db_name)
    user_dir = (_DB_ROOT / safe_user).resolve()
    if os.path.commonpath([str(_DB_ROOT), str(user_dir)]) != str(_DB_ROOT):
        raise ValueError("Invalid user database directory")
    if create_dir:
        user_dir.mkdir(parents=True, exist_ok=True)
    db_path = (user_dir / f"{safe_db}.db").resolve()
    if os.path.commonpath([str(user_dir), str(db_path)]) != str(user_dir):
        raise ValueError("Invalid database path")
    return db_path


def _cache_key(cred: Dict[str, Any]) -> str:
    """Build tenant-scoped cache key from user_id and database name."""
    safe_user = sanitize_user_id(cred.get("user_id"))
    safe_db = sanitize_db_name(cred.get("db_name"))
    return f"{safe_user}:{safe_db}"


def _get_engine(sql_credential: Dict[str, Any]):
    """Get or create ChatWithDatabase for this user-owned connection."""
    key = _cache_key(sql_credential)
    db_path = resolve_user_db_path(
        sql_credential.get("user_id"),
        sql_credential.get("db_name"),
        create_dir=False,
    )
    if not db_path.is_file():
        raise FileNotFoundError("Database not found for this user. Please upload data first.")
    if key in _engine_cache:
        return _engine_cache[key]

    engine = ChatWithDatabase(db_path=str(db_path))
    _engine_cache[key] = engine
    return engine


def process_sql_chat(question: str, sql_credential: Dict[str, Any]) -> Dict[str, Any]:
    """Process a natural-language question against the user's DuckDB database."""
    question = (question or "").strip()
    if not question:
        return {"bot_answer": "Please ask a question about your data."}

    try:
        engine = _get_engine(sql_credential)
        result = engine.ask(question)
        
        if result.get("success"):
            return {
                "bot_answer": result.get("response", "No answer generated."),
                "sql": result.get("sql"),
                "data": result.get("data"),
            }
        
        error_msg = result.get("error") or "Unknown error"
        return {"bot_answer": f"Query failed: {error_msg}"}

    except (ValueError, FileNotFoundError) as e:
        return {"bot_answer": str(e)}
    except Exception as e:
        logger.exception("SQL chat processing failed")
        return {"bot_answer": "Sorry, I couldn't process that question."}


def ingest_to_duckdb(
    file_path: str,
    db_name: str = None,
    table_name: str = None,
    user_id: Optional[str] = None,
) -> bool:
    """Ingest a CSV or Excel file into a user-scoped DuckDB database."""
    if not user_id:
        raise ValueError("Authenticated user ID is required for DuckDB ingestion")
    if not db_name:
        db_name = os.getenv('DB_NAME', 'test')

    db_path = resolve_user_db_path(user_id, db_name, create_dir=True)
    abs_db_path = str(db_path)

    if not os.path.exists(file_path):
        logger.error(f"File not found: {file_path}")
        return False

    raw_table = table_name or Path(file_path).stem
    sanitized_name = sanitize_table_name(raw_table)

    try:
        # Load data with pandas
        ext = Path(file_path).suffix.lower()
        if ext == '.csv':
            df = pd.read_csv(file_path)
        elif ext in ('.xlsx', '.xls'):
            df = pd.read_excel(file_path)
        else:
            logger.error(f"Unsupported extension: {ext}")
            return False

        # Use native duckdb to ingest
        conn = duckdb.connect(abs_db_path)
        try:
            conn.register('temp_df', df)
            conn.execute(f'CREATE OR REPLACE TABLE "{sanitized_name}" AS SELECT * FROM temp_df')
            logger.info(f"Successfully ingested {len(df)} rows into {sanitized_name} in {abs_db_path}")
            return True
        finally:
            conn.close()

    except Exception as e:
        logger.error(f"DuckDB Ingestion error: {e}")
        return False

async def register_duckdb_mapping(user_id: str, db_name: str, table_name: str):
    """Store database mapping in MongoDB."""
    db = get_db()
    mapping = {
        "user_id": user_id,
        "db_name": db_name,
        "table_name": table_name,
        "type": "duckdb",
        "created_at": datetime.utcnow().isoformat()
    }
    await db.db_mappings.update_one(
        {"user_id": user_id, "db_name": db_name},
        {"$set": mapping},
        upsert=True
    )
