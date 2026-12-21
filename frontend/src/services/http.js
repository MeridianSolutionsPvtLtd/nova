// ─── HTTP Core ─────────────────────────────────────────
// The one authenticated transport for the whole app: token storage, the
// fetch wrapper with 401→refresh retry, WebSocket/asset URL helpers, blob
// downloads, and FastAPI error parsing. Feature modules (auth.api, agents.api,
// arena.api, chats.api) build on these primitives — no other file should talk
// to fetch() or localStorage tokens directly.
import { API_BASE, STORAGE_KEYS } from '../config/env.js';

export { API_BASE };

// ─── URL Helpers ───────────────────────────────────────
/** Resolve backend-relative URLs such as /outputs/... for UI assets. */
export function resolveApiUrl(pathOrUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = API_BASE.replace(/\/$/, '');
  const path = String(pathOrUrl).startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${path}`;
}

/** WebSocket URL for live execution traces (same host as API_BASE). */
export function getTraceWebSocketUrl(traceId) {
  if (!traceId) return '';

  let wsBase;
  if (/^https?:\/\//i.test(API_BASE)) {
    wsBase = API_BASE.replace(/^http/i, (m) => (m.toLowerCase() === 'https' ? 'wss' : 'ws'));
  } else if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const path = String(API_BASE || '/api').replace(/\/$/, '');
    wsBase = `${proto}//${window.location.host}${path.startsWith('/') ? path : `/${path}`}`;
  } else {
    wsBase = String(API_BASE || '/api').replace(/\/$/, '');
  }

  // The backend route is /api/ws/trace/{id}; add /api when the base is a bare origin.
  const root = wsBase.replace(/\/$/, '');
  const apiRoot = /\/api$/i.test(root) ? root : `${root}/api`;
  const url = `${apiRoot}/ws/trace/${encodeURIComponent(traceId)}`;
  // Browsers cannot set headers on WebSockets; the backend reads the JWT from `token`.
  const token = getAccessToken();
  return token ? `${url}?token=${encodeURIComponent(token)}` : url;
}

// ─── Token Management ──────────────────────────────────
export function getAccessToken() {
  return localStorage.getItem(STORAGE_KEYS.accessToken);
}

export function getRefreshToken() {
  return localStorage.getItem(STORAGE_KEYS.refreshToken);
}

export function setTokens(access, refresh) {
  localStorage.setItem(STORAGE_KEYS.accessToken, access);
  localStorage.setItem(STORAGE_KEYS.refreshToken, refresh);
}

export function setAccessToken(access) {
  localStorage.setItem(STORAGE_KEYS.accessToken, access);
}

export function clearTokens() {
  localStorage.removeItem(STORAGE_KEYS.accessToken);
  localStorage.removeItem(STORAGE_KEYS.refreshToken);
}

// ─── Error Parsing ─────────────────────────────────────
/** Parse FastAPI `detail` (string or validation array) from error JSON. */
export function parseApiErrorDetail(err) {
  if (!err || typeof err !== 'object') return null;
  const d = err.detail;
  if (typeof d === 'string') return d;
  if (d && typeof d === 'object') {
    if (d.message) return d.message;
    if (d.msg) return d.msg;
  }
  if (Array.isArray(d)) {
    return d
      .map((item) => (item && typeof item === 'object' && (item.msg || item.message) ? (item.msg || item.message) : String(item)))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof err.message === 'string') return err.message;
  return null;
}

// ─── Daily File Quota Header Helpers ───────────────────
export const DAILY_FILE_REMAINING_EVENT = 'meridian:daily_file_remaining';

/** Read X-Daily-File-Remaining header as a non-negative integer, or null if absent. */
export function extractDailyFileRemaining(res) {
  const raw = res?.headers?.get?.('X-Daily-File-Remaining');
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : null;
}

/** Notify active UI hooks when a response updates daily remaining file quota. */
export function emitDailyFileRemaining(remaining) {
  if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0) return;
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DAILY_FILE_REMAINING_EVENT, { detail: { remaining } }));
  }
}

// ─── Auth Failure Handler ──────────────────────────────
export function handleAuthFailure() {
  clearTokens();
  try {
    localStorage.removeItem(STORAGE_KEYS.user);
  } catch (_) {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('meridian:auth_expired'));
  }
}

// ─── Deduplicated In-Flight Refresh ────────────────────
let inFlightRefresh = null;

export async function refreshAccessToken() {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    handleAuthFailure();
    return false;
  }

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!res.ok) {
        handleAuthFailure();
        return false;
      }

      const data = await res.json();
      if (!data?.access_token) {
        handleAuthFailure();
        return false;
      }

      // /api/auth/refresh returns only a new access_token (the refresh token is
      // long-lived and NOT re-issued). Preserve the existing refresh token.
      setTokens(data.access_token, data.refresh_token || refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

// ─── Authenticated Fetch Wrapper ───────────────────────
export async function apiFetch(path, options = {}) {
  const { _retry, ...fetchOptions } = options;
  const token = getAccessToken();
  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...fetchOptions.headers,
  };

  const isAuthEndpoint = (
    path.startsWith('/api/auth/refresh') ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/register')
  );

  const cleanPath = (API_BASE.endsWith('/api') && path.startsWith('/api/'))
    ? path.slice(4)
    : path;

  let res = await fetch(`${API_BASE}${cleanPath}`, { ...fetchOptions, headers });

  // If 401 on an authenticated endpoint, not already retried, and a refresh token exists
  if (res.status === 401 && !_retry && !isAuthEndpoint && getRefreshToken()) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      const retryToken = getAccessToken();
      const retryHeaders = {
        ...headers,
        ...(retryToken ? { Authorization: `Bearer ${retryToken}` } : {}),
      };
      res = await fetch(`${API_BASE}${cleanPath}`, {
        ...fetchOptions,
        headers: retryHeaders,
      });
    }
  }

  return res;
}

// ─── Authenticated File Download ───────────────────────
/** Trigger browser download from an authenticated GET that returns a file/blob. */
export async function downloadAuthenticatedFile(path, fallbackFilename) {
  const token = getAccessToken();
  let res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await fetch(`${API_BASE}${path}`, {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      typeof err.detail === 'string' ? err.detail : err.detail || `Download failed (${res.status})`
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";\n]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
