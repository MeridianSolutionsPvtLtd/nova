"""HubSpot provider — maps CRM v3 REST responses into canonical records."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from nova.tools.connectors.crm.canonical import (
    CanonicalRecord,
    ExtensionField,
    Money,
    RecordPage,
    RecordType,
    StageInfo,
    prefixed_id,
)
from nova.tools.connectors.crm.projection import nonempty_extensions
from nova.tools.connectors.crm.connectors.base import CrmProviderError
from nova.observability.logger import get_logger

logger = get_logger(__name__)

_DEFAULT_BASE_URL = "https://api.hubapi.com"

# Lean default projections. Anything beyond these arrives via extensions when
# the caller asks, never dumped wholesale into context.
_CONTACT_PROPERTIES = ["firstname", "lastname", "email", "company", "hubspot_owner_id", "lifecyclestage"]
_DEAL_PROPERTIES = [
    "dealname", "amount", "deal_currency_code", "dealstage", "closedate",
    "pipeline", "hubspot_owner_id", "hs_deal_stage_probability", "notes_last_updated",
]


def _base_url() -> str:
    return (os.getenv("HUBSPOT_API_BASE_URL") or _DEFAULT_BASE_URL).rstrip("/")


def _parse_dt(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def _record_url(object_path: str, native_id: str) -> str:
    portal = (os.getenv("HUBSPOT_PORTAL_ID") or "").strip()
    if not portal:
        return ""
    return f"https://app.hubspot.com/contacts/{portal}/{object_path}/{native_id}"


class HubSpotProvider:
    provider_id = "hubspot"
    id_prefix = "hs"

    def __init__(self, timeout_seconds: float = 30.0):
        self._timeout = httpx.Timeout(timeout_seconds)

    async def _request(
        self,
        access_token: str,
        method: str,
        path: str,
        *,
        json_body: Optional[dict[str, Any]] = None,
        params: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {access_token}"}
        async with httpx.AsyncClient(
            base_url=_base_url(), timeout=self._timeout, follow_redirects=False
        ) as client:
            response = await client.request(
                method, path, json=json_body, params=params, headers=headers
            )
        if response.status_code == 401:
            raise CrmProviderError("CRM authorization was rejected")
        if response.status_code == 429:
            raise CrmProviderError("CRM rate limit reached — retry shortly")
        if response.status_code >= 400:
            logger.error(
                f"HubSpot request failed: {method} {path} -> {response.status_code}"
            )
            raise CrmProviderError("CRM request failed")
        return response.json()

    # ---------------- mapping ----------------

    def _extensions_from(
        self, properties: dict[str, Any], consumed: set[str]
    ) -> list[ExtensionField]:
        extensions = [
            ExtensionField(
                api_name=key,
                label=key.replace("_", " ").strip().title() or key,
                value=value,
            )
            for key, value in sorted(properties.items())
            if key not in consumed
        ]
        return nonempty_extensions(extensions)

    def _map_contact(self, item: dict[str, Any]) -> CanonicalRecord:
        native_id = str(item.get("id") or "")
        props = item.get("properties") or {}
        name = " ".join(
            part for part in [props.get("firstname"), props.get("lastname")] if part
        ).strip()
        consumed = {"firstname", "lastname", "email", "company", "createdate", "lastmodifieddate"}
        return CanonicalRecord(
            record_id=prefixed_id(self.id_prefix, native_id),
            record_type=RecordType.PERSON,
            provider=self.provider_id,
            native_id=native_id,
            name=name or (props.get("email") or ""),
            email=props.get("email") or None,
            organization=props.get("company") or None,
            url=_record_url("record/0-1", native_id) or None,
            created_at=_parse_dt(item.get("createdAt")),
            updated_at=_parse_dt(item.get("updatedAt")),
            extensions=self._extensions_from(props, consumed),
        )

    def _map_deal(self, item: dict[str, Any]) -> CanonicalRecord:
        native_id = str(item.get("id") or "")
        props = item.get("properties") or {}
        amount: Optional[Money] = None
        raw_amount = props.get("amount")
        if raw_amount not in (None, ""):
            try:
                amount = Money(
                    amount=float(raw_amount),
                    currency=(props.get("deal_currency_code") or "USD"),
                )
            except (TypeError, ValueError):
                amount = None
        probability: Optional[float] = None
        raw_probability = props.get("hs_deal_stage_probability")
        if raw_probability not in (None, ""):
            try:
                probability = min(max(float(raw_probability), 0.0), 1.0)
            except (TypeError, ValueError):
                probability = None
        stage_name = props.get("dealstage") or ""
        stage = (
            StageInfo(
                name=stage_name,
                probability=probability,
                is_closed=probability in (0.0, 1.0),
                is_won=probability == 1.0,
            )
            if stage_name
            else None
        )
        consumed = {
            "dealname", "amount", "deal_currency_code", "dealstage", "closedate",
            "hs_deal_stage_probability", "notes_last_updated",
        }
        return CanonicalRecord(
            record_id=prefixed_id(self.id_prefix, native_id),
            record_type=RecordType.DEAL,
            provider=self.provider_id,
            native_id=native_id,
            name=props.get("dealname") or "",
            stage=stage,
            amount=amount,
            close_date=_parse_dt(props.get("closedate")),
            url=_record_url("record/0-3", native_id) or None,
            created_at=_parse_dt(item.get("createdAt")),
            updated_at=_parse_dt(item.get("updatedAt")),
            last_activity=props.get("notes_last_updated") or None,
            extensions=self._extensions_from(props, consumed),
        )

    # ---------------- operations ----------------

    async def _search(
        self,
        access_token: str,
        object_type: str,
        query: str,
        properties: list[str],
        max_results: int,
    ) -> dict[str, Any]:
        body = {
            "query": (query or "").strip(),
            "properties": properties,
            "limit": max(1, min(int(max_results), 50)),
        }
        return await self._request(
            access_token, "POST", f"/crm/v3/objects/{object_type}/search", json_body=body
        )

    async def find_contacts(
        self, access_token: str, query: str, *, max_results: int
    ) -> RecordPage:
        payload = await self._search(
            access_token, "contacts", query, _CONTACT_PROPERTIES, max_results
        )
        return RecordPage(
            records=[self._map_contact(item) for item in payload.get("results") or []],
            total_count=payload.get("total"),
            cursor=((payload.get("paging") or {}).get("next") or {}).get("after"),
        )

    async def search_deals(
        self, access_token: str, query: str, *, max_results: int
    ) -> RecordPage:
        payload = await self._search(
            access_token, "deals", query, _DEAL_PROPERTIES, max_results
        )
        return RecordPage(
            records=[self._map_deal(item) for item in payload.get("results") or []],
            total_count=payload.get("total"),
            cursor=((payload.get("paging") or {}).get("next") or {}).get("after"),
        )

    async def get_deal_context(
        self, access_token: str, native_deal_id: str
    ) -> CanonicalRecord:
        native = str(native_deal_id or "").strip()
        if not native.isdigit():
            raise CrmProviderError("Deal id is not a valid HubSpot record id")
        payload = await self._request(
            access_token,
            "GET",
            f"/crm/v3/objects/deals/{native}",
            params={"properties": ",".join(_DEAL_PROPERTIES)},
        )
        return self._map_deal(payload)

    async def log_activity(
        self, access_token: str, native_record_id: str, note: str
    ) -> dict[str, Any]:
        native = str(native_record_id or "").strip()
        body_text = (note or "").strip()
        if not native.isdigit() or not body_text:
            raise CrmProviderError("A record id and note body are both required")
        payload = await self._request(
            access_token,
            "POST",
            "/crm/v3/objects/notes",
            json_body={
                "properties": {
                    "hs_note_body": body_text[:4000],
                    "hs_timestamp": datetime.now(timezone.utc).isoformat(),
                },
                "associations": [
                    {
                        "to": {"id": native},
                        "types": [
                            {
                                "associationCategory": "HUBSPOT_DEFINED",
                                "associationTypeId": 214,
                            }
                        ],
                    }
                ],
            },
        )
        return {"note_id": str(payload.get("id") or ""), "attached_to": prefixed_id(self.id_prefix, native)}

    async def fetch_properties(
        self, access_token: str, object_type: str
    ) -> list[dict[str, Any]]:
        allowed = {"contacts", "companies", "deals", "tickets"}
        if object_type not in allowed:
            raise CrmProviderError("Object type is not enabled for schema discovery")
        payload = await self._request(
            access_token, "GET", f"/crm/v3/properties/{object_type}"
        )
        return [
            {
                "api_name": item.get("name"),
                "label": item.get("label"),
                "field_type": item.get("type"),
                "custom": not item.get("hubspotDefined", False),
                "options": [
                    option.get("value")
                    for option in (item.get("options") or [])[:50]
                ],
            }
            for item in payload.get("results") or []
            if item.get("name")
        ]
