"""Schemas and models for agent website publication lifecycle."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


PublicationStatus = Literal["active", "disabled", "revoked"]
PublicationChannel = Literal["website"]
WidgetMode = Literal["floating", "embedded"]
WidgetTheme = Literal["light", "dark", "system"]
WidgetPosition = Literal["bottom-right", "bottom-left"]

_HEX_COLOR_RE = re.compile(r"^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$")
_HOSTNAME_RE = re.compile(
    r"^(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}|localhost|127\.0\.0\.1)$"
)


def normalize_origin(raw: str) -> str:
    """
    Validates and normalizes an allowed web origin according to RFC 6454 / WHATWG URL standards.
    Requires exact origins (scheme://host[:port]).
    Wildcard domains (e.g. *.acme.com) are strictly rejected in the MVP.
    HTTPS is required for all public domains; HTTP is permitted only for localhost/127.0.0.1.
    Strictly rejects paths, credentials, query strings, fragments, or malformed hostnames.
    """
    cleaned = (raw or "").strip()
    if not cleaned:
        raise ValueError("Origin cannot be blank")

    # Reject any wildcard attempts in the MVP
    if "*" in cleaned:
        raise ValueError(
            f"Wildcard origins are not supported in the MVP: '{raw}'. Provide an exact origin (e.g. https://example.com)."
        )

    # Reject whitespace within origin
    if any(char.isspace() for char in cleaned):
        raise ValueError(f"Origin '{raw}' contains invalid whitespace")

    # Check for explicit non-http/https schemes (e.g. javascript:alert(1), ftp://foo)
    if ":" in cleaned and not cleaned.startswith(("http://", "https://")):
        scheme_candidate = cleaned.split(":", 1)[0].lower()
        if scheme_candidate not in {"http", "https"} and not scheme_candidate.startswith("localhost"):
            raise ValueError(f"Invalid scheme in origin '{raw}': only http and https are allowed")

    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"

    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError(f"Invalid scheme in origin '{raw}': only http and https are allowed")

    if parsed.username or parsed.password:
        raise ValueError(f"Origin '{raw}' must not contain user credentials")

    # Check for paths beyond root /
    if parsed.path and parsed.path != "/":
        raise ValueError(f"Origin '{raw}' must not contain a path: provide origin only (e.g., https://example.com)")

    if parsed.query:
        raise ValueError(f"Origin '{raw}' must not contain query parameters")

    if parsed.fragment:
        raise ValueError(f"Origin '{raw}' must not contain fragments")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError(f"Origin '{raw}' contains an invalid port: {exc}") from exc

    if port is not None and not (1 <= port <= 65535):
        raise ValueError(f"Origin '{raw}' port must be between 1 and 65535")

    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError(f"Origin '{raw}' does not contain a valid host")

    # Validate hostname syntax
    if not _HOSTNAME_RE.fullmatch(host):
        raise ValueError(
            f"Origin '{raw}' contains an invalid hostname: must be a valid FQDN, localhost, or 127.0.0.1"
        )

    # Enforce HTTPS for non-local origins
    is_local = host in {"localhost", "127.0.0.1"}
    if parsed.scheme == "http" and not is_local:
        raise ValueError(f"Insecure HTTP origin '{raw}' is only allowed for localhost or 127.0.0.1; public origins must use https://")

    # Reconstruct normalized origin: scheme://host[:port]
    port_part = f":{port}" if port and port not in {80, 443} else ""
    return f"{parsed.scheme}://{host}{port_part}"


class RateLimitsPolicy(BaseModel):
    """Rate limits and usage quotas for public visitor access."""
    model_config = ConfigDict(extra="ignore")

    requests_per_minute_session: int = Field(default=15, ge=1, le=120)
    requests_per_minute_publication: int = Field(default=120, ge=1, le=1000)
    daily_quota: int = Field(default=2000, ge=1, le=100000)

    @model_validator(mode="before")
    @classmethod
    def map_legacy_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            mapped = dict(data)
            if "requests_per_minute_per_session" in mapped:
                mapped["requests_per_minute_session"] = mapped.pop("requests_per_minute_per_session")
            if "requests_per_minute_per_publication" in mapped:
                mapped["requests_per_minute_publication"] = mapped.pop("requests_per_minute_per_publication")
            if "daily_turn_quota" in mapped:
                mapped["daily_quota"] = mapped.pop("daily_turn_quota")
            return mapped
        return data

    @model_validator(mode="after")
    def validate_rate_limit_coherence(self) -> RateLimitsPolicy:
        if self.requests_per_minute_session > self.requests_per_minute_publication:
            raise ValueError(
                "requests_per_minute_session cannot exceed requests_per_minute_publication"
            )
        return self


class AgentPublicationCreateRequest(BaseModel):
    """Payload submitted by the authenticated agent owner to create a website publication."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    channel: PublicationChannel = "website"
    widget_mode: WidgetMode = "floating"
    theme: WidgetTheme = "light"
    primary_color: str = "#0066FF"
    agent_title: Optional[str] = Field(default=None, max_length=120)
    greeting_message: str = Field(
        default="Hello! How can I assist you today?",
        min_length=1,
        max_length=1000,
    )
    placeholder_text: str = Field(
        default="Ask a question or type a command…",
        min_length=1,
        max_length=200,
    )
    widget_position: WidgetPosition = "bottom-right"
    allowed_origins: list[str] = Field(default_factory=list, max_length=50)
    allowed_tools: list[str] = Field(default_factory=list, max_length=50)
    rate_limits: RateLimitsPolicy = Field(default_factory=RateLimitsPolicy)
    show_powered_by: bool = True

    @field_validator("primary_color")
    @classmethod
    def validate_hex_color(cls, value: str) -> str:
        value = value.strip()
        if not _HEX_COLOR_RE.fullmatch(value):
            raise ValueError("primary_color must be a valid hex color code (e.g. #0066FF)")
        return value

    @field_validator("allowed_origins")
    @classmethod
    def validate_and_normalize_origins(cls, origins: list[str]) -> list[str]:
        normalized: list[str] = []
        seen: set[str] = set()
        for raw in origins:
            clean = normalize_origin(raw)
            if clean not in seen:
                seen.add(clean)
                normalized.append(clean)
        return normalized

    @field_validator("allowed_tools")
    @classmethod
    def enforce_empty_tools(cls, tools: list[str]) -> list[str]:
        if tools:
            raise ValueError("Public tools cannot be enabled in this release; allowed_tools must be empty")
        return []


class AgentPublicationUpdateRequest(BaseModel):
    """Owner payload for updating an existing publication."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Optional[Literal["active", "disabled"]] = None
    widget_mode: Optional[WidgetMode] = None
    theme: Optional[WidgetTheme] = None
    primary_color: Optional[str] = None
    agent_title: Optional[str] = Field(default=None, max_length=120)
    greeting_message: Optional[str] = Field(default=None, min_length=1, max_length=1000)
    placeholder_text: Optional[str] = Field(default=None, min_length=1, max_length=200)
    widget_position: Optional[WidgetPosition] = None
    allowed_origins: Optional[list[str]] = Field(default=None, max_length=50)
    allowed_tools: Optional[list[str]] = Field(default=None, max_length=50)
    rate_limits: Optional[RateLimitsPolicy] = None
    show_powered_by: Optional[bool] = None

    @field_validator("primary_color")
    @classmethod
    def validate_optional_hex_color(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        if not _HEX_COLOR_RE.fullmatch(value):
            raise ValueError("primary_color must be a valid hex color code (e.g. #0066FF)")
        return value

    @field_validator("allowed_origins")
    @classmethod
    def validate_optional_origins(cls, origins: Optional[list[str]]) -> Optional[list[str]]:
        if origins is None:
            return None
        normalized: list[str] = []
        seen: set[str] = set()
        for raw in origins:
            clean = normalize_origin(raw)
            if clean not in seen:
                seen.add(clean)
                normalized.append(clean)
        return normalized

    @field_validator("allowed_tools")
    @classmethod
    def enforce_empty_tools_on_update(cls, tools: Optional[list[str]]) -> Optional[list[str]]:
        if tools:
            raise ValueError("Public tools cannot be enabled in this release; allowed_tools must be empty")
        return [] if tools is not None else None


class AgentPublicationResponse(BaseModel):
    """Full publication details returned to the authenticated owner."""
    publication_id: str
    agent_id: str
    status: PublicationStatus
    channel: str = "website"
    publish_token: Optional[str] = None
    token_masked: str
    widget_mode: WidgetMode = "floating"
    theme: WidgetTheme = "light"
    primary_color: str = "#0066FF"
    agent_title: str
    greeting_message: str
    placeholder_text: str
    widget_position: WidgetPosition = "bottom-right"
    allowed_origins: list[str] = Field(default_factory=list)
    allowed_tools: list[str] = Field(default_factory=list)
    rate_limits: dict[str, int] = Field(default_factory=dict)
    show_powered_by: bool = True
    embed_snippets: dict[str, str] = Field(default_factory=dict)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    rotated_at: Optional[str] = None
    revoked_at: Optional[str] = None


class TokenRotationResponse(BaseModel):
    """Payload returned immediately after rotating a public token."""
    publication_id: str
    agent_id: str
    status: PublicationStatus
    new_publish_token: str
    token_masked: str
    embed_snippets: dict[str, str] = Field(default_factory=dict)
    rotated_at: str
    previous_token_status: str = "revoked"


class PublicAgentProfileResponse(BaseModel):
    """Sanitized agent appearance metadata returned to anonymous visitors."""
    publication_id: str
    agent_title: str
    greeting_message: str
    placeholder_text: str
    widget_mode: WidgetMode = "floating"
    theme: WidgetTheme = "light"
    primary_color: str = "#0066FF"
    widget_position: WidgetPosition = "bottom-right"
    show_powered_by: bool = True
    supports_files: bool = False


class VisitorSessionCreateRequest(BaseModel):
    """Optional payload when initiating a public visitor session."""
    model_config = ConfigDict(extra="ignore")
    origin: Optional[str] = None


class VisitorSessionResponse(BaseModel):
    """Session credentials issued to an anonymous visitor."""
    session_token: str
    thread_id: str
    expires_at: str
    session_ttl_seconds: int = 86400
    rate_limits: dict[str, int] = Field(default_factory=dict)


class PublicAgentRunRequest(BaseModel):
    """Turn request payload submitted by a public visitor."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    message: str = Field(..., min_length=1, max_length=4000)
    thread_id: Optional[str] = None
    client_turn_id: Optional[str] = None


class PublicAgentRunResponse(BaseModel):
    """Execution turn response returned to a public visitor."""
    status: Literal["success", "error"] = "success"
    response: str
    thread_id: str
    turn_id: str
    completed_at: str


class PublicThreadMessage(BaseModel):
    """Individual message in a public conversation thread."""
    role: Literal["user", "assistant"]
    content: str
    timestamp: str


class PublicThreadHistoryResponse(BaseModel):
    """Public message history scoped to a visitor's bound thread."""
    thread_id: str
    messages: list[PublicThreadMessage] = Field(default_factory=list)

