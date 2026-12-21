"""Schemas shared by the tool governance layer."""

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AgentToolGovernance(BaseModel):
    """Owner-editable restrictions for one tool assigned to one agent."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    purpose: Optional[str] = Field(default=None, max_length=1000)
    usage_instruction: Optional[str] = Field(default=None, max_length=4000)
    confirmation_required: bool = False
    timeout_seconds: Optional[int] = Field(default=None, ge=1, le=3600)
    max_results: Optional[int] = Field(default=None, ge=1, le=10000)
    default_parameters: dict[str, Any] = Field(default_factory=dict)

    @field_validator("purpose", "usage_instruction")
    @classmethod
    def reject_blank_optional_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        if not value.strip():
            raise ValueError("must not be blank")
        return value.strip()
