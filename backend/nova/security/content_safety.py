from ipaddress import ip_address
import socket
from typing import Optional, List
from urllib.parse import urlsplit

import httpx
from azure.ai.contentsafety import ContentSafetyClient
from azure.core.credentials import AzureKeyCredential
from azure.core.exceptions import HttpResponseError
from azure.ai.contentsafety.models import AnalyzeTextOptions
from nova.settings import settings
from nova.security.guardrails import GuardrailEngine
from nova.observability.logger import get_logger

logger = get_logger(__name__)


def _validate_content_safety_endpoint(endpoint: str) -> str:
    """Validate that Content Safety outbound endpoint uses HTTPS and an approved Azure host."""
    raw = (endpoint or "").strip().rstrip("/")
    parsed = urlsplit(raw)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        raise ValueError("Azure Content Safety endpoint must be a valid HTTPS URL.")
    if parsed.username or parsed.password or parsed.fragment or parsed.query:
        raise ValueError("Azure Content Safety endpoint must not contain credentials, query parameters, or fragments.")

    hostname = parsed.hostname.lower().rstrip(".")
    try:
        ip_address(hostname)
    except ValueError:
        pass
    else:
        raise ValueError("Azure Content Safety endpoint must not use a literal IP address.")

    allowed_suffixes = tuple(
        item.strip().lower().lstrip(".")
        for item in getattr(settings, "CONTENT_SAFETY_ALLOWED_HOST_SUFFIXES", ())
        if item.strip()
    )
    if not allowed_suffixes or not any(
        hostname == suffix or hostname.endswith(f".{suffix}")
        for suffix in allowed_suffixes
    ):
        raise ValueError("Azure Content Safety endpoint host is not an approved Azure host.")

    port = parsed.port or 443
    try:
        addresses = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError("Azure Content Safety endpoint hostname could not be resolved.") from exc

    resolved = {item[4][0] for item in addresses if item and item[4]}
    if not resolved or any(not ip_address(addr).is_global for addr in resolved):
        raise ValueError("Azure Content Safety endpoint must resolve only to public IP addresses.")

    return raw


def _resolve_content_safety_credentials(credentials: Optional[dict]) -> tuple[str, str]:
    """Resolve endpoint and API key as an indivisible pair without cross-source fallback."""
    creds = credentials or {}
    if "AZURE_CONTENT_SAFETY_ENDPOINT" in creds or "AZURE_CONTENT_SAFETY_API_KEY" in creds:
        endpoint = str(creds.get("AZURE_CONTENT_SAFETY_ENDPOINT") or "").strip().rstrip("/")
        key = str(creds.get("AZURE_CONTENT_SAFETY_API_KEY") or "").strip()
        return endpoint, key

    endpoint = str(getattr(settings, "AZURE_CONTENT_SAFETY_ENDPOINT", "") or "").strip().rstrip("/")
    key = str(getattr(settings, "AZURE_CONTENT_SAFETY_API_KEY", "") or "").strip()
    return endpoint, key


def analyze_text_safety(text: str, credentials: dict = None):
    endpoint, key = _resolve_content_safety_credentials(credentials)

    if not endpoint or not key:
        logger.error("Azure Content Safety credentials missing")
        raise ValueError("Azure Content Safety credentials are not configured. Please add them in your profile.")

    endpoint = _validate_content_safety_endpoint(endpoint)
    client = ContentSafetyClient(endpoint, AzureKeyCredential(key))
    request = AnalyzeTextOptions(text=text)

    try:
        response = client.analyze_text(request)
        result = {}

        for item in response.categories_analysis:
            result[item.category.lower()] = {
                "severity": item.severity
            }
        return result

    except HttpResponseError as e:
        logger.error(f"Analyze text failed (HTTP Error): {e}", exc_info=True)
        raise e
    except Exception as e:
        logger.error(f"Analyze text failed: {e}", exc_info=True)
        raise e


def analyze_shield_prompt(
    user_prompt: str,
    documents: Optional[List[str]] = None,
    credentials: dict = None,
) -> dict:
    """
    Analyze user prompt and optional documents for direct and indirect prompt injection attacks.
    Uses Azure Content Safety Shield Prompt API if configured, with GuardrailEngine local analysis as a baseline/fallback.
    """
    endpoint, key = _resolve_content_safety_credentials(credentials)

    # 1. Local GuardrailEngine baseline check
    local_prompt_signal = GuardrailEngine.analyze_prompt_injection(user_prompt)
    local_doc_signals = [GuardrailEngine.analyze_prompt_injection(doc) for doc in (documents or [])]
    any_local_attack = local_prompt_signal.get("is_suspicious") or any(d.get("is_suspicious") for d in local_doc_signals)

    # 2. If Azure credentials not configured, return local guardrail analysis
    if not endpoint or not key:
        return {
            "attack_detected": any_local_attack,
            "source": "local_guardrails",
            "user_prompt_analysis": {
                "attack_detected": local_prompt_signal.get("is_suspicious", False),
                "severity": local_prompt_signal.get("severity", "none"),
                "matches": local_prompt_signal.get("matches", []),
            },
            "documents_analysis": [
                {
                    "attack_detected": d.get("is_suspicious", False),
                    "severity": d.get("severity", "none"),
                    "matches": d.get("matches", []),
                }
                for d in local_doc_signals
            ],
        }

    # 3. Validate outbound destination before contacting Azure Content Safety
    endpoint = _validate_content_safety_endpoint(endpoint)

    try:
        url = f"{endpoint}/contentsafety/text:shieldPrompt?api-version=2024-09-01"
        payload = {"userPrompt": user_prompt}
        if documents:
            payload["documents"] = documents

        headers = {
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/json",
        }
        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            resp = client.post(url, json=payload, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                up = data.get("userPromptAnalysis", {})
                docs_res = data.get("documentsAnalysis", [])
                azure_attack = up.get("attackDetected", False) or any(d.get("attackDetected", False) for d in docs_res)
                return {
                    "attack_detected": bool(azure_attack or any_local_attack),
                    "source": "azure_prompt_shields",
                    "user_prompt_analysis": up,
                    "documents_analysis": docs_res,
                }
    except Exception as e:
        logger.warning(f"Azure Prompt Shields API call failed, falling back to local guardrails: {e}")

    return {
        "attack_detected": any_local_attack,
        "source": "local_guardrails_fallback",
        "user_prompt_analysis": {
            "attack_detected": local_prompt_signal.get("is_suspicious", False),
            "severity": local_prompt_signal.get("severity", "none"),
            "matches": local_prompt_signal.get("matches", []),
        },
        "documents_analysis": [
            {
                "attack_detected": d.get("is_suspicious", False),
                "severity": d.get("severity", "none"),
                "matches": d.get("matches", []),
            }
            for d in local_doc_signals
        ],
    }
