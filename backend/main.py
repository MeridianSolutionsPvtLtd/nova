"""
Meridian AI Arena — Unified FastAPI Backend
Merges AI MeridianAI Arena services + Agent MeridianAI Arena agents.
"""

import sys

# chromadb (pulled in by crewai) rejects sqlite3 < 3.35 at import time, and the
# App Service image ships an older build. pysqlite3 bundles its own SQLite, so
# alias it before anything can import the stdlib module.
try:
    __import__("pysqlite3")
    sys.modules["sqlite3"] = sys.modules.pop("pysqlite3")
except ModuleNotFoundError:
    pass

import os
import asyncio
from contextlib import AsyncExitStack, asynccontextmanager
from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
# Adjust path to the project root directory
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from nova.settings import settings, validate_security_settings
from nova.storage.mongo import connect_to_mongo, close_mongo_connection, get_db
from nova.api.middleware.request_logging import LoggingMiddleware
from nova.api.middleware.path_fixer import PathFixerMiddleware
from nova.api.middleware.errors import register_safe_error_handlers
from nova.observability.logger import get_logger, pipeline_event
from nova.agents.service import initialize_agent_storage
from nova.prebuilt_agents.call_audit.service import warmup_azure_stt
from nova.api.routes.teams import router as teams_router
from nova.integrations.teams import create_teams_app
logger = get_logger(__name__)

async def seed_default_user():
    """Optionally create an explicitly configured bootstrap user."""
    if not settings.SEED_DEFAULT_USER:
        return
    try:
        db = get_db()
        existing = await db.users.find_one({"email": settings.DEFAULT_USER_EMAIL})
        if not existing:
            from nova.auth.service import hash_password
            from datetime import datetime, timezone

            await db.users.insert_one({
                "name": settings.DEFAULT_USER_NAME,
                "email": settings.DEFAULT_USER_EMAIL,
                "password": hash_password(settings.DEFAULT_USER_PASSWORD),
                "created_at": datetime.now(timezone.utc).isoformat(),
                "hit_counts": {
                    "openai": 0, "vision": 0, "document": 0, "search": 0,
                    "language": 0, "speech": 0, "translator": 0,
                    "content_safety": 0, "video_analysis": 0,
                },
                "agent_hits": {
                    "call_audit": 0, "contract_analysis": 0,
                    "recruitment": 0, "data_insights": 0,
                    "compliance_policy": 0, "invoice_finance": 0,
                    "legal_agent": 0, "gd": 0,
                },
                "total_tokens": 0,
                "storage_used_bytes": 0,
                "storage_limit_bytes": 500 * 1024 * 1024,
            })
            logger.info("Seeded configured bootstrap user")
        else:
            logger.info("Configured bootstrap user already exists")
    except Exception as e:
        logger.error(f"Failed to seed default user: {e}", exc_info=True)
        raise

@asynccontextmanager
async def lifespan(app: FastAPI):
    stack = AsyncExitStack()
    try:
        validate_security_settings()
        await connect_to_mongo()
        pipeline_event("Database", "completed", status="connected")
        await initialize_agent_storage()   # indexes first — collections are empty here
        pipeline_event("Catalog", "completed", status="ready")
        await _start_document_indexing()
        await seed_default_user()          # insert user only after indexes exist
        # Warm up local models only when Ollama is the selected provider. Azure
        # mode must not make a localhost Ollama request during startup.
        from nova.llm.settings import get_llm_provider, warmup_ollama_models
        if get_llm_provider() == "ollama":
            await asyncio.to_thread(warmup_ollama_models)
            pipeline_event("LLM", "completed", provider="ollama")
        else:
            logger.info("Skipping Ollama warmup; configured LLM provider is Azure OpenAI")
            pipeline_event("LLM", "completed", provider="azure_openai")
        # Run warmup task in the background safely during lifespan startup
        asyncio.create_task(warmup_azure_stt())
        # Initialize Teams messaging endpoint on the existing FastAPI app.
        await teams_app.initialize()
        logger.info("Microsoft Teams bot initialized")
    except Exception as e:
        await stack.aclose()
        logger.critical(f"Startup failed: {e}", exc_info=True)
        raise
    yield
    await _stop_document_indexing()        # before Mongo closes: it re-queues interrupted jobs
    await stack.aclose()
    await close_mongo_connection()


async def _start_document_indexing():
    """Attachment indexes + resume indexing jobs left over from a previous run.

    Non-fatal: if this fails the API still serves; uploads stay 'queued' and are
    picked up on the next successful start or via POST /files/{id}/reindex.
    Must run after initialize_agent_storage(), which connects AgentRuntimeStore.db.
    """
    try:
        from nova.files import jobs, store as attachment_store
        await attachment_store.ensure_indexes()
        resumed = await jobs.resume_pending()
        pipeline_event("DocumentIndex", "completed", resumed_jobs=resumed)
    except Exception as e:
        logger.error(f"Document indexing startup failed (continuing without it): {e}", exc_info=True)


async def _stop_document_indexing():
    try:
        from nova.files import jobs
        await jobs.shutdown()
    except Exception as e:
        logger.warning(f"Document indexing shutdown incomplete: {e}")

app = FastAPI(
    title="Meridian AI Arena API",
    version="2.0.0",
    lifespan=lifespan,
)


@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return Response(status_code=204)
app.include_router(teams_router)
# Initialize the Microsoft Teams SDK using the existing FastAPI server.
# This registers the Teams messaging endpoint without starting another server.
teams_app = create_teams_app(app)

register_safe_error_handlers(app)

app.add_middleware(PathFixerMiddleware)
app.add_middleware(LoggingMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials="*" not in settings.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── AI Service Routers ──────────────────────────────────────────────
from nova.api.routes.azure_ai import (
    openai,
    search,
    vision,
    document,
    language,
    speech,
    translator,
    content_safety,
    video,
    image,
)
from nova.api.routes import auth, credentials
from nova.api.routes import connections as connections_router_module
from nova.api.routes import chat as chat_router_module
from nova.api.routes import agents as agents_router_module
from nova.api.routes import capabilities as capabilities_router_module
from nova.api.routes import mcp as mcp_connections_router_module
from nova.api.routes import microsoft_setup as mcp_microsoft_setup_router_module
from nova.api.routes import tool_executions as tool_executions_router_module
from nova.api.routes import agent_files as agent_files_router_module
from nova.api.routes import agent_registry as agent_registry_router_module
from nova.api.routes import trace as trace_router_module
from nova.api.routes import agent_publications as agent_publications_router_module
from nova.api.routes import public_agents as public_agents_router_module

app.include_router(auth.router)
app.include_router(credentials.router)
app.include_router(connections_router_module.router)
app.include_router(chat_router_module.router)
app.include_router(agent_files_router_module.router)
app.include_router(trace_router_module.router)
app.include_router(agents_router_module.router)
app.include_router(agent_publications_router_module.router)
app.include_router(public_agents_router_module.router)
app.include_router(capabilities_router_module.router)
# Designed and implemented by Rajadurai R.
# Register the owner-scoped MCP onboarding and OAuth surface with the application.
app.include_router(mcp_connections_router_module.router)
# Guided Microsoft consent for the Microsoft support MCP server.
app.include_router(mcp_microsoft_setup_router_module.router)
app.include_router(tool_executions_router_module.router)
app.include_router(agent_registry_router_module.router)
app.include_router(openai.router)
app.include_router(search.router)
app.include_router(vision.router)
app.include_router(document.router)
app.include_router(language.router)
app.include_router(speech.router)
app.include_router(translator.router)
app.include_router(content_safety.router)
app.include_router(video.router)
app.include_router(image.router)

# ── Agent Routers ────────────────────────────────────────────────────
from nova.prebuilt_agents.call_audit.router import router as call_audit_router
from nova.prebuilt_agents.recruitment.router import router as recruitment_router
from nova.prebuilt_agents.group_discussion.router import router as gd_router
from nova.prebuilt_agents.compliance.router import router as compliance_router
from nova.prebuilt_agents.data_insights.router import router as data_insights_router
from nova.prebuilt_agents.invoice_finance.router import router as invoice_finance_router
from nova.prebuilt_agents.legal.router import router as legal_router
from nova.prebuilt_agents.sql_agent.router import router as sql_agent_router

app.include_router(call_audit_router)
app.include_router(recruitment_router)
app.include_router(gd_router)
app.include_router(compliance_router)
app.include_router(data_insights_router)
app.include_router(invoice_finance_router)
app.include_router(legal_router)
app.include_router(sql_agent_router)

@app.get("/")
def read_root():
    return {"message": "Welcome to Meridian AI Arena API"}

@app.get("/health")
def health_check():
    return _health_payload()

@app.get("/api/health")
def api_health_check():
    return _health_payload()


def _health_payload() -> dict:
    return {
        "status": "healthy",
        "service": "Meridian AI Arena",
        "tool_runtime": {
            "enabled": settings.ENABLE_GOVERNED_TOOL_RUNTIME,
            "registry_provider": "mongodb",
            "external_transport": "direct_https",
            "native_mcp_enabled": settings.ENABLE_NATIVE_MCP_SERVER,
        },
    }