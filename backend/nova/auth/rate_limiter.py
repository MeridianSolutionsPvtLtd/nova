"""Rate limiting interface, sliding-window implementation, and FastAPI dependencies."""

from __future__ import annotations

import ipaddress
import math
import threading
import time
from abc import ABC, abstractmethod
from collections import OrderedDict, deque
from dataclasses import dataclass
from typing import Callable, Optional

from fastapi import Depends, HTTPException, Request, Response, status

from nova.settings import settings
from nova.auth.dependencies import get_current_user


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    retry_after: int
    reset_seconds: int


class BaseRateLimiter(ABC):
    """Abstract rate limiter interface for server-side abuse prevention."""

    @abstractmethod
    def check_and_consume(
        self,
        key: str,
        limit: int,
        window_seconds: int = 60,
    ) -> tuple[bool, int]:
        """
        Atomically check whether a request is allowed under the rate limit.
        If allowed, records the hit and returns (True, 0).
        If rejected, returns (False, retry_after_seconds).
        """
        pass

    @abstractmethod
    def check_and_consume_detailed(
        self,
        key: str,
        limit: int,
        window_seconds: int = 60,
    ) -> RateLimitResult:
        """
        Atomically check whether a request is allowed and return rich rate limit details.
        """
        pass

    @abstractmethod
    def reset(self, key: Optional[str] = None) -> None:
        """Reset counters for a specific key, or all keys if key is None."""
        pass


class InMemoryRateLimiter(BaseRateLimiter):
    """
    Sliding-window rate limiter storing request timestamps in memory.
    Suitable for single-replica deployments. Encapsulated behind BaseRateLimiter
    so it can be substituted with Redis or Azure Cache for Redis when horizontally scaling.
    """

    def __init__(self, max_buckets: int = 50000) -> None:
        self._lock = threading.Lock()
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()
        self._max_buckets = max(1, int(max_buckets))
        self._last_cleanup = time.monotonic()

    def check_and_consume_detailed(
        self,
        key: str,
        limit: int,
        window_seconds: int = 60,
    ) -> RateLimitResult:
        if limit <= 0:
            return RateLimitResult(
                allowed=False,
                limit=0,
                remaining=0,
                retry_after=window_seconds,
                reset_seconds=window_seconds,
            )

        now = time.monotonic()
        cutoff = now - window_seconds

        with self._lock:
            # Periodic cleanup of empty or stale keys to bound memory usage
            if now - self._last_cleanup > 300:
                self._cleanup_stale_buckets(cutoff)
                self._last_cleanup = now

            queue = self._buckets.get(key)
            if queue is None:
                if len(self._buckets) >= self._max_buckets:
                    self._cleanup_stale_buckets(cutoff)
                    while len(self._buckets) >= self._max_buckets and self._buckets:
                        self._buckets.popitem(last=False)
                queue = deque()
                self._buckets[key] = queue
            else:
                self._buckets.move_to_end(key)

            # Evict timestamps outside the sliding window
            while queue and queue[0] <= cutoff:
                queue.popleft()

            if len(queue) < limit:
                queue.append(now)
                remaining = limit - len(queue)
                oldest = queue[0]
                reset_seconds = max(1, int(math.ceil(oldest + window_seconds - now)))
                return RateLimitResult(
                    allowed=True,
                    limit=limit,
                    remaining=remaining,
                    retry_after=0,
                    reset_seconds=reset_seconds,
                )

            # Rate limit reached; calculate retry_after from oldest hit in current window
            oldest = queue[0]
            retry_after = max(1, int(math.ceil(oldest + window_seconds - now)))
            return RateLimitResult(
                allowed=False,
                limit=limit,
                remaining=0,
                retry_after=retry_after,
                reset_seconds=retry_after,
            )

    def check_and_consume(
        self,
        key: str,
        limit: int,
        window_seconds: int = 60,
    ) -> tuple[bool, int]:
        result = self.check_and_consume_detailed(key, limit, window_seconds)
        return result.allowed, result.retry_after

    def reset(self, key: Optional[str] = None) -> None:
        with self._lock:
            if key is None:
                self._buckets.clear()
            else:
                self._buckets.pop(key, None)

    def _cleanup_stale_buckets(self, cutoff: float) -> None:
        """Prune idle or expired buckets."""
        stale_keys = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
        for k in stale_keys:
            self._buckets.pop(k, None)


_global_limiter: Optional[BaseRateLimiter] = None


def get_rate_limiter() -> BaseRateLimiter:
    """Return the active rate limiter instance."""
    global _global_limiter
    if _global_limiter is None:
        _global_limiter = InMemoryRateLimiter()
    return _global_limiter


def set_rate_limiter(limiter: BaseRateLimiter) -> None:
    """Inject a custom rate limiter instance (useful for testing)."""
    global _global_limiter
    _global_limiter = limiter


def _parse_ip_address(
    value: str,
) -> Optional[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    """Parse an IPv4 or IPv6 address, returning None if malformed."""
    candidate = (value or "").strip()
    if not candidate:
        return None
    try:
        return ipaddress.ip_address(candidate)
    except ValueError:
        return None


def _trusted_proxy_networks() -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
    """Parse configured trusted proxy CIDRs, ignoring invalid entries."""
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    for raw_cidr in settings.TRUSTED_PROXY_CIDRS:
        cidr = (raw_cidr or "").strip()
        if not cidr:
            continue
        try:
            networks.append(ipaddress.ip_network(cidr, strict=False))
        except ValueError:
            continue
    return networks


def _is_trusted_proxy(
    ip_str: str,
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network],
) -> bool:
    addr = _parse_ip_address(ip_str)
    if addr is None or not networks:
        return False
    return any(addr in network for network in networks)


def get_client_ip(request: Request) -> str:
    """
    Extract client IP from request, trusting X-Forwarded-For / X-Real-IP only
    when the direct peer belongs to TRUSTED_PROXY_CIDRS.
    """
    direct_host = (
        request.client.host.strip()
        if request.client and request.client.host and request.client.host.strip()
        else "127.0.0.1"
    )
    trusted_networks = _trusted_proxy_networks()
    if not _is_trusted_proxy(direct_host, trusted_networks):
        return direct_host

    x_forwarded_for = (
        request.headers.get("x-forwarded-for")
        or request.headers.get("X-Forwarded-For")
    )
    if x_forwarded_for:
        valid_ips: list[str] = []
        for part in x_forwarded_for.split(","):
            parsed = _parse_ip_address(part)
            if parsed is not None:
                valid_ips.append(str(parsed))
        for candidate in reversed(valid_ips):
            if not _is_trusted_proxy(candidate, trusted_networks):
                return candidate
        if valid_ips:
            return valid_ips[0]

    x_real_ip = (
        request.headers.get("x-real-ip")
        or request.headers.get("X-Real-IP")
    )
    if x_real_ip:
        parsed_real = _parse_ip_address(x_real_ip)
        if parsed_real is not None:
            return str(parsed_real)

    return direct_host


def enforce_rate_limit(
    key: str,
    limit: int,
    window_seconds: int = 60,
    detail: Optional[str] = None,
    response: Optional[Response] = None,
) -> RateLimitResult:
    """
    Imperative helper to enforce rate limit on a specific key.
    Raises HTTPException(429) if rejected, and adds rate limit headers if response provided.
    """
    if not getattr(settings, "RATE_LIMIT_ENABLED", True):
        return RateLimitResult(allowed=True, limit=limit, remaining=limit, retry_after=0, reset_seconds=0)

    result = get_rate_limiter().check_and_consume_detailed(key, limit, window_seconds)

    if response is not None:
        response.headers["X-RateLimit-Limit"] = str(result.limit)
        response.headers["X-RateLimit-Remaining"] = str(result.remaining)
        response.headers["X-RateLimit-Reset"] = str(result.reset_seconds)

    if not result.allowed:
        error_msg = detail or "Too many requests. Please try again later."
        headers = {
            "Retry-After": str(result.retry_after),
            "X-RateLimit-Limit": str(result.limit),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": str(result.retry_after),
        }
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=error_msg,
            headers=headers,
        )

    return result


class RateLimiter:
    """
    FastAPI dependency for endpoint rate limiting.
    Example:
        @router.post("/chat", dependencies=[Depends(RateLimiter(limit=60, window_seconds=60, scope="openai_chat"))])
    """

    def __init__(
        self,
        limit: int,
        window_seconds: int = 60,
        scope: str = "default",
        by_ip: bool = True,
        by_user: bool = False,
        key_func: Optional[Callable[[Request], Optional[str]]] = None,
        error_message: Optional[str] = None,
        key_prefix: Optional[str] = None,
    ) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self.scope = key_prefix or scope
        self.by_ip = by_ip
        self.by_user = by_user
        self.key_func = key_func
        self.error_message = error_message

    def __call__(self, request: Request, response: Response) -> None:
        if not getattr(settings, "RATE_LIMIT_ENABLED", True):
            return

        key = None
        if self.key_func is not None:
            key = self.key_func(request)

        if not key:
            if self.by_user:
                # Only use user identity already verified by authentication middleware
                user_id = getattr(request.state, "user_id", None)
                if not user_id and hasattr(request.state, "jwt_payload"):
                    user_id = request.state.jwt_payload.get("sub")
                if user_id:
                    key = f"{self.scope}:user:{user_id}"

            if not key and self.by_ip:
                client_ip = get_client_ip(request)
                key = f"{self.scope}:ip:{client_ip}"

        if not key:
            key = f"{self.scope}:default"

        enforce_rate_limit(
            key=key,
            limit=self.limit,
            window_seconds=self.window_seconds,
            detail=self.error_message,
            response=response,
        )


class AuthenticatedRateLimiter:
    """
    FastAPI dependency for per-user rate limiting after JWT + revocation authentication.
    Runs get_current_user first so invalid/revoked tokens cannot touch user counters.
    """

    def __init__(
        self,
        limit: int,
        window_seconds: int = 60,
        scope: str = "default",
        error_message: Optional[str] = None,
        key_prefix: Optional[str] = None,
    ) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self.scope = key_prefix or scope
        self.error_message = error_message

    def __call__(
        self,
        response: Response,
        current_user: dict = Depends(get_current_user),
    ) -> None:
        if not getattr(settings, "RATE_LIMIT_ENABLED", True):
            return

        user_id = str(current_user.get("_id") or "").strip()
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authenticated user is required",
            )

        enforce_rate_limit(
            key=f"{self.scope}:user:{user_id}",
            limit=self.limit,
            window_seconds=self.window_seconds,
            detail=self.error_message,
            response=response,
        )
