"""Canonical CRM records: a thin normalized core plus preserved extensions."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CrmModel(BaseModel):
    """Reject unknown fields so provider drift surfaces as an error, not silence."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class RecordType(str, Enum):
    PERSON = "person"
    ORGANIZATION = "organization"
    DEAL = "deal"
    ACTIVITY = "activity"


class Money(CrmModel):
    """Amount and currency travel together; a bare number is never stored."""

    amount: float
    currency: str = Field(min_length=3, max_length=3, description="ISO 4217 code")

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.upper()


class StageInfo(CrmModel):
    """Native stage passed through untouched; only closed/won flags are canonical."""

    name: str = Field(min_length=1, max_length=200)
    probability: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    is_closed: bool = False
    is_won: bool = False


class ExtensionField(CrmModel):
    """A provider or custom field preserved verbatim instead of being dropped."""

    api_name: str = Field(min_length=1, max_length=200)
    label: str = Field(min_length=1, max_length=200)
    field_type: str = Field(default="string", max_length=60)
    value: Any = None


class CanonicalRecord(CrmModel):
    """One CRM record in the thin-core shape shared by every provider.

    Core fields are the only ones every CRM can populate. Everything else —
    including all custom fields — is carried in `extensions` with its human
    label and API name intact, so nothing the tenant configured is lost.
    """

    record_id: str = Field(min_length=1, max_length=250, description="Prefixed id, e.g. 'hs:14209871'")
    record_type: RecordType
    provider: str = Field(min_length=1, max_length=60)
    native_id: str = Field(min_length=1, max_length=200)
    name: str = Field(default="", max_length=500)
    owner: Optional[str] = Field(default=None, max_length=200)
    url: Optional[str] = Field(default=None, max_length=2048)
    email: Optional[str] = Field(default=None, max_length=320)
    organization: Optional[str] = Field(default=None, max_length=500)
    stage: Optional[StageInfo] = None
    amount: Optional[Money] = None
    close_date: Optional[datetime] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    last_activity: Optional[str] = Field(default=None, max_length=500)
    extensions: list[ExtensionField] = Field(default_factory=list, max_length=200)

    @field_validator("record_id")
    @classmethod
    def require_provider_prefix(cls, value: str) -> str:
        if ":" not in value:
            raise ValueError("record_id must carry a provider prefix, e.g. 'hs:123'")
        return value


class RecordPage(CrmModel):
    """A bounded slice of matching records with explicit truncation facts."""

    records: list[CanonicalRecord] = Field(default_factory=list, max_length=100)
    total_count: Optional[int] = Field(default=None, ge=0)
    cursor: Optional[str] = Field(default=None, max_length=2000)

    @property
    def truncated(self) -> bool:
        if self.total_count is None:
            return self.cursor is not None
        return len(self.records) < self.total_count


def prefixed_id(provider_prefix: str, native_id: str) -> str:
    """Build the cross-provider record id ('hs:123'); bare ids never circulate."""
    prefix = (provider_prefix or "").strip().lower()
    native = str(native_id or "").strip()
    if not prefix or not native:
        raise ValueError("provider_prefix and native_id are both required")
    return f"{prefix}:{native}"