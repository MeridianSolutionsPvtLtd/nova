"""Provider contract every concrete CRM integration must satisfy."""

from __future__ import annotations

from typing import Any, Protocol

from nova.tools.connectors.crm.canonical import CanonicalRecord, RecordPage


class CrmProviderError(RuntimeError):
    """Raised with a safe, generic message; provider internals stay in logs."""


class CrmProvider(Protocol):
    """All calls execute as the end user via the supplied delegated token.

    Providers never receive credentials to store — a fresh access token is
    passed per call so the CRM enforces its own sharing rules and field-level
    security for that user.
    """

    provider_id: str
    id_prefix: str

    async def find_contacts(
        self, access_token: str, query: str, *, max_results: int
    ) -> RecordPage: ...

    async def search_deals(
        self, access_token: str, query: str, *, max_results: int
    ) -> RecordPage: ...

    async def get_deal_context(
        self, access_token: str, native_deal_id: str
    ) -> CanonicalRecord: ...

    async def log_activity(
        self, access_token: str, native_record_id: str, note: str
    ) -> dict[str, Any]: ...

    async def fetch_properties(
        self, access_token: str, object_type: str
    ) -> list[dict[str, Any]]: ...
