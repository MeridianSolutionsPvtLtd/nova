
import os
from pathlib import Path
from urllib.parse import urlsplit
from dotenv import load_dotenv
from nova.paths import BACKEND_ROOT

# Prioritize .env in the AI-Arena directory, falling back to current working directory
_env_path = BACKEND_ROOT / ".env"
if _env_path.exists():
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()


def validate_public_base_url(value: str) -> str:
    """Validate a deployment-owned public origin, never a user-supplied redirect."""
    value = value.strip()
    if not value:
        return ""
    parsed = urlsplit(value)
    try:
        parsed.port
    except ValueError as exc:
        raise ValueError("PUBLIC_BASE_URL has an invalid port") from exc
    if (
        parsed.scheme not in {"https", "http"}
        or not parsed.hostname
        or parsed.username is not None or parsed.password is not None
        or parsed.path not in {"", "/"} or parsed.query or parsed.fragment
        or "?" in value or "#" in value or "\\" in value
        or any(character.isspace() or ord(character) < 32 for character in value)
        or (parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1"})
    ):
        raise ValueError("PUBLIC_BASE_URL must be an HTTPS origin without credentials, path, query or fragment (HTTP allowed only for localhost/127.0.0.1)")
    return value.rstrip("/")


class Settings:
    """Central configuration accessed via environment variables."""

    PUBLIC_BASE_URL: str = validate_public_base_url(os.getenv("PUBLIC_BASE_URL", ""))

    # MongoDB
    MONGODB_URI: str = os.getenv("MONGODB_URI", "")
    MONGODB_NAME: str = os.getenv("MONGODB_NAME", "meridianarena")
    MONGODB_COLLECTION_NAME: str = os.getenv("MONGODB_COLLECTION_NAME", "users")

    # JWT
    JWT_SECRET: str = os.getenv("JWT_SECRET", "change-me")
    JWT_REFRESH_SECRET: str = os.getenv("JWT_REFRESH_SECRET", "change-me-refresh")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))
    REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))

    # Microsoft OAuth for Teams account linking
    MICROSOFT_CLIENT_ID: str = (
        os.getenv("MICROSOFT_CLIENT_ID")
        or os.getenv("CLIENT_ID")
        or os.getenv("AZURE_CLIENT_ID")
        or ""
    ).strip()

    MICROSOFT_CLIENT_SECRET: str = (
        os.getenv("MICROSOFT_CLIENT_SECRET")
        or os.getenv("CLIENT_SECRET")
        or os.getenv("AZURE_CLIENT_SECRET")
        or ""
    ).strip()
    MICROSOFT_TENANT_ID: str = (
        os.getenv("MICROSOFT_TENANT_ID")
        or os.getenv("TENANT_ID")
        or os.getenv("AZURE_TENANT_ID")
        or ""
    ).strip()
    MICROSOFT_REDIRECT_URI: str = (
        os.getenv("MICROSOFT_REDIRECT_URI")
        or "http://localhost:5000/api/teams/oauth/callback"
    ).strip()
    FRONTEND_URL: str = (
        os.getenv("FRONTEND_URL")
        or os.getenv("FRONTEND_RESET_URL", "").replace("/reset-password", "").replace("/reset", "")
        or "http://localhost:5173"
    ).strip().rstrip("/")

    # Credential Encryption
    CREDENTIAL_ENCRYPTION_KEY: str = os.getenv("CREDENTIAL_ENCRYPTION_KEY", "")

    AGENT_REGISTRY_TEST_TIMEOUT_SECONDS: int = max(
        5, min(int(os.getenv("AGENT_REGISTRY_TEST_TIMEOUT_SECONDS", "30")), 120)
    )
    AGENT_REGISTRY_RUN_TIMEOUT_SECONDS: int = max(
        5, min(int(os.getenv("AGENT_REGISTRY_RUN_TIMEOUT_SECONDS", "120")), 600)
    )
    AGENT_REGISTRY_ALLOWED_HOST_SUFFIXES: tuple[str, ...] = tuple(
        value.strip().lower().lstrip(".")
        for value in (
            os.getenv("AGENT_REGISTRY_ALLOWED_HOST_SUFFIXES")
            or "services.ai.azure.com,api.azureml.ms"
        ).split(",")
        if value.strip()
    )
    CONTENT_SAFETY_ALLOWED_HOST_SUFFIXES: tuple[str, ...] = tuple(
        value.strip().lower().lstrip(".")
        for value in (
            os.getenv("CONTENT_SAFETY_ALLOWED_HOST_SUFFIXES")
            or (
                "cognitiveservices.azure.com,"
                "api.cognitive.microsoft.com,"
                "cognitiveservices.azure.us,"
                "cognitiveservices.azure.cn"
            )
        ).split(",")
        if value.strip()
    )

    # Optional bootstrap account
    SEED_DEFAULT_USER: bool = os.getenv("SEED_DEFAULT_USER", "false").lower() == "true"
    DEFAULT_USER_NAME: str = os.getenv("DEFAULT_USER_NAME", "")
    DEFAULT_USER_EMAIL: str = os.getenv("DEFAULT_USER_EMAIL", "")
    DEFAULT_USER_PASSWORD: str = os.getenv("DEFAULT_USER_PASSWORD", "")

    # High-risk tools
    ENABLE_UNSAFE_PYTHON_TOOL: bool = (
        os.getenv("ENABLE_UNSAFE_PYTHON_TOOL", "false").lower() == "true"
    )
    ENABLE_ADVANCED_WEB_TOOL: bool = (
        os.getenv("ENABLE_ADVANCED_WEB_TOOL", "false").lower() == "true"
    )

    # Native MCP
    ENABLE_NATIVE_MCP_SERVER: bool = (
        os.getenv("ENABLE_NATIVE_MCP_SERVER", "false").lower() == "true"
    )
    ENABLE_GOVERNED_TOOL_RUNTIME: bool = (
        os.getenv("ENABLE_GOVERNED_TOOL_RUNTIME", "false").lower() == "true"
    )

    APP_ENV: str = os.getenv("APP_ENV", "development").strip().lower()

    CAPABILITY_MANAGEMENT_ACCESS: str = (
        os.getenv("CAPABILITY_MANAGEMENT_ACCESS") or "admin"
    ).strip().lower()

    MCP_MAX_REQUEST_BYTES: int = int(os.getenv("MCP_MAX_REQUEST_BYTES", "1048576"))
    MCP_MAX_RESPONSE_BYTES: int = int(os.getenv("MCP_MAX_RESPONSE_BYTES", "5242880"))

    MCP_ALLOWED_ENDPOINT_HOSTS: list[str] = [
        item.strip()
        for item in os.getenv("MCP_ALLOWED_ENDPOINT_HOSTS", "").split(",")
        if item.strip()
    ]

    MCP_VALIDATION_MAX_AGE_SECONDS: int = int(
        os.getenv("MCP_VALIDATION_MAX_AGE_SECONDS", "900")
    )
    MCP_SERVER_VALIDATION_TIMEOUT_SECONDS: int = int(
        os.getenv("MCP_SERVER_VALIDATION_TIMEOUT_SECONDS", "30")
    )
    MCP_MAX_DISCOVERED_TOOLS: int = int(os.getenv("MCP_MAX_DISCOVERED_TOOLS", "500"))
    MCP_MAX_CONNECTIONS_PER_USER: int = int(os.getenv("MCP_MAX_CONNECTIONS_PER_USER", "10"))
    MCP_MAX_ACTIVE_TOOLS_PER_AGENT: int = int(os.getenv("MCP_MAX_ACTIVE_TOOLS_PER_AGENT", "30"))

    # CORS
    CORS_ORIGINS: list = os.getenv("CORS_ORIGINS", "*").split(",")

    # Rate Limiting
    RATE_LIMIT_ENABLED: bool = os.getenv("RATE_LIMIT_ENABLED", "true").lower() == "true"
    TRUSTED_PROXY_CIDRS: tuple[str, ...] = tuple(
        value.strip()
        for value in os.getenv("TRUSTED_PROXY_CIDRS", "").split(",")
        if value.strip()
    )
    RATE_LIMIT_LOGIN_IP_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_LOGIN_IP_PER_MINUTE", "20"))
    RATE_LIMIT_LOGIN_EMAIL_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_LOGIN_EMAIL_PER_MINUTE", "10"))
    RATE_LIMIT_REGISTER_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_REGISTER_PER_MINUTE", "5"))
    RATE_LIMIT_FORGOT_PASSWORD_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_FORGOT_PASSWORD_PER_MINUTE", "5"))
    RATE_LIMIT_RESET_PASSWORD_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_RESET_PASSWORD_PER_MINUTE", "10"))
    RATE_LIMIT_REFRESH_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_REFRESH_PER_MINUTE", "30"))
    RATE_LIMIT_CHANGE_PASSWORD_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_CHANGE_PASSWORD_PER_MINUTE", "5"))
    RATE_LIMIT_AI_SERVICE_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_AI_SERVICE_PER_MINUTE", "60"))

    # Daily Query Quota (Shared Pool)
    DAILY_QUERY_LIMIT: int = int(os.getenv("DAILY_QUERY_LIMIT", "50"))
    DAILY_QUERY_LIMIT_ENABLED: bool = os.getenv("DAILY_QUERY_LIMIT_ENABLED", "true").lower() == "true"
    EXEMPT_ADMINS_FROM_DAILY_LIMIT: bool = os.getenv("EXEMPT_ADMINS_FROM_DAILY_LIMIT", "true").lower() == "true"

    # File Upload Quotas
    MAX_FILES_PER_CHAT: int = int(os.getenv("MAX_FILES_PER_CHAT", "5"))
    DAILY_FILE_UPLOAD_LIMIT: int = int(os.getenv("DAILY_FILE_UPLOAD_LIMIT", "10"))
    DAILY_FILE_UPLOAD_LIMIT_ENABLED: bool = os.getenv("DAILY_FILE_UPLOAD_LIMIT_ENABLED", "true").lower() == "true"

    # Web Search Quota
    DAILY_WEB_SEARCH_LIMIT: int = int(os.getenv("DAILY_WEB_SEARCH_LIMIT", "10"))
    DAILY_WEB_SEARCH_LIMIT_ENABLED: bool = os.getenv("DAILY_WEB_SEARCH_LIMIT_ENABLED", "true").lower() == "true"

    # Azure OpenAI
    AZURE_OPENAI_ENDPOINT: str = os.getenv("AZURE_OPENAI_ENDPOINT", "")
    AZURE_OPENAI_API_KEY: str = os.getenv("AZURE_OPENAI_API_KEY", "")
    AZURE_OPENAI_DEPLOYMENT_NAME: str = os.getenv("AZURE_OPENAI_DEPLOYMENT_NAME", "")

    AZURE_OPENAI_IMAGE_ENDPOINT: str = os.getenv("AZURE_OPENAI_IMAGE_ENDPOINT", "")
    AZURE_OPENAI_IMAGE_API_KEY: str = os.getenv("AZURE_OPENAI_IMAGE_API_KEY", "")
    AZURE_OPENAI_IMAGE_DEPLOYMENT_NAME: str = os.getenv("AZURE_OPENAI_IMAGE_DEPLOYMENT_NAME", "")

    AZURE_SEARCH_ENDPOINT: str = os.getenv("AZURE_SEARCH_ENDPOINT", "")
    AZURE_SEARCH_API_KEY: str = os.getenv("AZURE_SEARCH_API_KEY", "")

    AZURE_VISION_ENDPOINT: str = os.getenv("AZURE_VISION_ENDPOINT", "")
    AZURE_VISION_API_KEY: str = os.getenv("AZURE_VISION_API_KEY", "")

    AZURE_DOCUMENT_ENDPOINT: str = os.getenv("AZURE_DOCUMENT_ENDPOINT", "")
    AZURE_DOCUMENT_API_KEY: str = os.getenv("AZURE_DOCUMENT_API_KEY", "")

    AZURE_LANGUAGE_ENDPOINT: str = os.getenv("AZURE_LANGUAGE_ENDPOINT", "")
    AZURE_LANGUAGE_API_KEY: str = os.getenv("AZURE_LANGUAGE_API_KEY", "")

    AZURE_SPEECH_KEY: str = os.getenv("AZURE_SPEECH_KEY", "")
    AZURE_SPEECH_REGION: str = os.getenv("AZURE_SPEECH_REGION", "")

    AZURE_TRANSLATOR_KEY: str = os.getenv("AZURE_TRANSLATOR_KEY", "")
    AZURE_TRANSLATOR_REGION: str = os.getenv("AZURE_TRANSLATOR_REGION", "")
    AZURE_TRANSLATOR_ENDPOINT: str = os.getenv("AZURE_TRANSLATOR_ENDPOINT", "")

    AZURE_CONTENT_SAFETY_ENDPOINT: str = os.getenv("AZURE_CONTENT_SAFETY_ENDPOINT", "")
    AZURE_CONTENT_SAFETY_API_KEY: str = os.getenv("AZURE_CONTENT_SAFETY_API_KEY", "")

    # Azure Computer Vision
    AZURE_VIDEO_VISION_ENDPOINT: str = os.getenv("AZURE_VIDEO_VISION_ENDPOINT", "")
    AZURE_VIDEO_VISION_API_KEY: str = os.getenv("AZURE_VIDEO_VISION_API_KEY", "")

    # Azure Speech
    AZURE_VIDEO_SPEECH_KEY: str = os.getenv("AZURE_VIDEO_SPEECH_KEY", "")
    AZURE_VIDEO_SPEECH_REGION: str = os.getenv("AZURE_VIDEO_SPEECH_REGION", "")

    UPLOAD_DIR: str = os.getenv("UPLOAD_DIR", "./uploads")
    MAX_VIDEO_SIZE_MB: int = int(os.getenv("MAX_VIDEO_SIZE_MB", 50))
    FRAME_INTERVAL_SECONDS: int = int(os.getenv("FRAME_INTERVAL_SECONDS", 3))
    MAX_VIDEO_DURATION_MINUTES: int = int(os.getenv("MAX_VIDEO_DURATION_MINUTES", 15))

    # Azure AI Foundry
    AZURE_AI_ENDPOINT: str = os.getenv("AZURE_AI_ENDPOINT", "")
    COMPLIANCE_AGENT_ID: str = os.getenv("COMPLIANCE_AGENT_ID", "")
    ATS_AGENT_ID: str = os.getenv("ATS_AGENT_ID", "")
    CALL_AUDIT_AGENT_ID: str = os.getenv("CALL_AUDIT_AGENT_ID", "")
    DATA_INSIGHTS_AGENT_ID: str = os.getenv("DATA_INSIGHTS_AGENT_ID", "")
    LEGAL_AGENT_ID: str = os.getenv("LEGAL_AGENT_ID", "")

    # Azure Blob Storage
    BLOB_CONNECTION_STRING: str = os.getenv("BLOB_CONNECTION_STRING", "")
    CONTAINER_NAME: str = os.getenv("CONTAINER_NAME", "user-uploads")
    STORAGE_LIMIT_MB: int = int(os.getenv("STORAGE_LIMIT_MB", 500))


SERVICE_CREDENTIAL_KEYS = {
    "openai": ["AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT_NAME"],
    "search": ["AZURE_SEARCH_ENDPOINT", "AZURE_SEARCH_API_KEY"],
    "vision": ["AZURE_VISION_ENDPOINT", "AZURE_VISION_API_KEY"],
    "document": ["AZURE_DOCUMENT_ENDPOINT", "AZURE_DOCUMENT_API_KEY"],
    "language": ["AZURE_LANGUAGE_ENDPOINT", "AZURE_LANGUAGE_API_KEY"],
    "speech": ["AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"],
    "translator": ["AZURE_TRANSLATOR_KEY", "AZURE_TRANSLATOR_REGION", "AZURE_TRANSLATOR_ENDPOINT"],
    "content_safety": ["AZURE_CONTENT_SAFETY_ENDPOINT", "AZURE_CONTENT_SAFETY_API_KEY"],
    "video_vision": ["AZURE_VIDEO_VISION_ENDPOINT", "AZURE_VIDEO_VISION_API_KEY"],
    "video_speech": ["AZURE_VIDEO_SPEECH_KEY", "AZURE_VIDEO_SPEECH_REGION"],
    "image_generation": ["AZURE_OPENAI_IMAGE_ENDPOINT", "AZURE_OPENAI_IMAGE_API_KEY", "AZURE_OPENAI_IMAGE_DEPLOYMENT_NAME"],
}


settings = Settings()


def validate_security_settings() -> None:
    """Validate security settings before application startup."""

    if len(settings.JWT_SECRET) < 32:
        raise RuntimeError("JWT_SECRET must contain at least 32 characters")

    if len(settings.JWT_REFRESH_SECRET) < 32:
        raise RuntimeError("JWT_REFRESH_SECRET must contain at least 32 characters")

    if settings.JWT_SECRET == settings.JWT_REFRESH_SECRET:
        raise RuntimeError("JWT access and refresh secrets must be different")

    if len(settings.CREDENTIAL_ENCRYPTION_KEY) < 32:
        raise RuntimeError("CREDENTIAL_ENCRYPTION_KEY must contain at least 32 characters")

    try:
        from cryptography.fernet import Fernet

        padded_key = settings.CREDENTIAL_ENCRYPTION_KEY + (
            "=" * (-len(settings.CREDENTIAL_ENCRYPTION_KEY) % 4)
        )
        Fernet(padded_key.encode())

    except Exception as exc:
        raise RuntimeError(
            "CREDENTIAL_ENCRYPTION_KEY must be a valid Fernet key"
        ) from exc

    if settings.CAPABILITY_MANAGEMENT_ACCESS not in {"authenticated", "admin"}:
        raise RuntimeError(
            "CAPABILITY_MANAGEMENT_ACCESS must be one of: admin, authenticated"
        )

    if not 1024 <= settings.MCP_MAX_REQUEST_BYTES <= 100 * 1024 * 1024:
        raise RuntimeError("MCP_MAX_REQUEST_BYTES must be between 1 KiB and 100 MiB")

    if not 1024 <= settings.MCP_MAX_RESPONSE_BYTES <= 100 * 1024 * 1024:
        raise RuntimeError("MCP_MAX_RESPONSE_BYTES must be between 1 KiB and 100 MiB")

    if not 60 <= settings.MCP_VALIDATION_MAX_AGE_SECONDS <= 86400:
        raise RuntimeError("MCP_VALIDATION_MAX_AGE_SECONDS must be between 60 and 86400")

    if not 1 <= settings.MCP_SERVER_VALIDATION_TIMEOUT_SECONDS <= 300:
        raise RuntimeError("MCP_SERVER_VALIDATION_TIMEOUT_SECONDS must be between 1 and 300")

    if not 1 <= settings.MCP_MAX_DISCOVERED_TOOLS <= 10000:
        raise RuntimeError("MCP_MAX_DISCOVERED_TOOLS must be between 1 and 10000")

    if not 1 <= settings.MCP_MAX_CONNECTIONS_PER_USER <= 1000:
        raise RuntimeError("MCP_MAX_CONNECTIONS_PER_USER must be between 1 and 1000")

    if not 1 <= settings.MCP_MAX_ACTIVE_TOOLS_PER_AGENT <= 200:
        raise RuntimeError("MCP_MAX_ACTIVE_TOOLS_PER_AGENT must be between 1 and 200")
