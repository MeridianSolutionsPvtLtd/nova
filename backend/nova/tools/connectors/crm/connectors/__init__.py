"""CRM connectors registry, factory, and exports."""

from __future__ import annotations

from typing import Dict, Type
from nova.tools.connectors.crm.connectors.base import CrmProvider, CrmProviderError
from nova.tools.connectors.crm.connectors.hubspot import HubSpotProvider

_PROVIDERS: dict[str, type] = {
    HubSpotProvider.provider_id: HubSpotProvider,
}


def get_provider(provider_id: str):
    """Return an instantiated CRM provider for the given provider ID."""
    normalized = (provider_id or "").strip().lower()
    provider_cls = _PROVIDERS.get(normalized)
    if provider_cls is None:
        raise ValueError(f"Unsupported CRM provider: {provider_id}")
    return provider_cls()


__all__ = [
    "CrmProvider",
    "CrmProviderError",
    "HubSpotProvider",
    "get_provider",
]
