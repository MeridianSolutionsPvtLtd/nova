// ─── Agent Publishing Service Interface ─────────────────────────────
// Frontend service for managing agent publishing configurations, owner lifecycle
// operations, live widget embed generation, and public visitor execution.
//
// All owner management operations communicate with authenticated endpoints
// under /api/agents/{agent_id}/publication using the user JWT via apiFetch.
//
// All public visitor operations communicate with /api/public/agents/* using
// zero owner credentials:
//   - X-Publication-Token for profile and session creation
//   - Authorization: Bearer <visitor_session_token> for execution turns & history
// Tokens are NEVER placed in URL paths, query parameters, or persistent storage.

import { API_BASE } from '../config/env.js';
import { apiFetch, parseApiErrorDetail } from './http.js';

export const PUBLISHING_CHANNELS = {
  WEBSITE: 'website',
};

export const WIDGET_MODES = {
  FLOATING: 'floating',
  EMBEDDED: 'embedded',
};

export const WIDGET_THEMES = {
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'system',
};

export const WIDGET_POSITIONS = {
  BOTTOM_RIGHT: 'bottom-right',
  BOTTOM_LEFT: 'bottom-left',
};

export const DEFAULT_PRESET_COLORS = [
  { name: 'Meridian Violet', value: '#6D28D9' },
  { name: 'Meridian Blue', value: '#0066FF' },
  { name: 'Indigo Accent', value: '#4F46E5' },
  { name: 'Emerald', value: '#059669' },
  { name: 'Royal Violet', value: '#7C3AED' },
  { name: 'Rose Coral', value: '#E11D48' },
  { name: 'Graphite', value: '#1E293B' },
];

export const DEFAULT_PUBLISH_SETTINGS = {
  channel: PUBLISHING_CHANNELS.WEBSITE,
  widgetMode: WIDGET_MODES.FLOATING,
  theme: WIDGET_THEMES.LIGHT,
  primaryColor: '#6D28D9',
  agentTitle: '',
  greetingMessage: 'Hello! How can I assist you today?',
  placeholderText: 'Ask a question or type a command…',
  widgetPosition: WIDGET_POSITIONS.BOTTOM_RIGHT,
  allowedOrigins: [],
  rateLimits: {
    requests_per_minute_session: 15,
    requests_per_minute_publication: 120,
    daily_quota: 2000,
  },
  showPoweredBy: true,
};

const LOCAL_STORAGE_KEY_PREFIX = 'nova_publish_config_';

/**
 * Checks whether live backend publishing endpoints are available.
 * Returns false by default for legacy Phase 2A guard, or true when checked for live website mode.
 */
export function isLivePublishingAvailable(mode = 'prototype') {
  return mode === 'live' || mode === 'website_live';
}

/**
 * Generates a mock or draft publishing token for preview purposes.
 * Does NOT invoke any backend token generation.
 */
export function generateDraftPublishToken(agentId) {
  const cleanId = String(agentId || 'agent').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  const randomSuffix = Math.random().toString(36).substring(2, 10);
  return `draft_${cleanId}_${randomSuffix}`;
}

/**
 * Normalizes publishing settings with robust fallbacks.
 */
export function normalizePublishSettings(settings = {}, agent = null) {
  const merged = { ...DEFAULT_PUBLISH_SETTINGS, ...settings };
  
  if (!merged.agentTitle && agent?.name) {
    merged.agentTitle = agent.name;
  }
  
  // Validate primary color
  if (!/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(merged.primaryColor)) {
    merged.primaryColor = DEFAULT_PUBLISH_SETTINGS.primaryColor;
  }

  // Validate widget mode
  if (!Object.values(WIDGET_MODES).includes(merged.widgetMode)) {
    merged.widgetMode = WIDGET_MODES.FLOATING;
  }

  // Validate position
  if (!Object.values(WIDGET_POSITIONS).includes(merged.widgetPosition)) {
    merged.widgetPosition = WIDGET_POSITIONS.BOTTOM_RIGHT;
  }

  // Normalize allowedOrigins to array
  if (typeof merged.allowedOrigins === 'string') {
    merged.allowedOrigins = merged.allowedOrigins
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (!Array.isArray(merged.allowedOrigins)) {
    merged.allowedOrigins = [];
  }

  return merged;
}

/**
 * Retrieves draft publishing configuration from client storage for offline previews.
 */
export function getStoredPublishSettings(agentId, agent = null) {
  if (!agentId) return normalizePublishSettings({}, agent);

  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${agentId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizePublishSettings(parsed, agent);
    }
  } catch (err) {
    console.warn('Failed to load stored publish settings for agent:', agentId, err);
  }

  return normalizePublishSettings({}, agent);
}

/**
 * Saves draft publishing configuration to localStorage (isolated client-side).
 */
export function saveDraftPublishSettings(agentId, settings) {
  if (!agentId) return false;
  try {
    const normalized = normalizePublishSettings(settings);
    localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${agentId}`, JSON.stringify(normalized));
    return true;
  } catch (err) {
    console.warn('Failed to save draft publish settings:', err);
    return false;
  }
}

// ─── Authenticated Owner Publication Endpoints ──────────────────────────────

/**
 * Fetches existing publication metadata for an agent.
 * Returns null if the agent has not yet been published (HTTP 404).
 */
export async function apiGetAgentPublication(agentId) {
  if (!agentId) throw new Error('Agent ID is required');

  const res = await apiFetch(`/api/agents/${agentId}/publication`, {
    method: 'GET',
  });

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch publication (${res.status})`);
  }

  return await res.json();
}

/**
 * Publishes an agent to the public web.
 * Returns publication metadata and the ONE-TIME raw plaintext publish_token.
 */
export async function apiCreateAgentPublication(agentId, settings) {
  if (!agentId) throw new Error('Agent ID is required');

  const normalized = normalizePublishSettings(settings);
  const payload = {
    channel: 'website',
    widget_mode: normalized.widgetMode,
    theme: normalized.theme,
    primary_color: normalized.primaryColor,
    agent_title: normalized.agentTitle,
    greeting_message: normalized.greetingMessage,
    placeholder_text: normalized.placeholderText,
    widget_position: normalized.widgetPosition,
    allowed_origins: normalized.allowedOrigins || [],
    allowed_tools: [],
    rate_limits: normalized.rateLimits || DEFAULT_PUBLISH_SETTINGS.rateLimits,
    show_powered_by: normalized.showPoweredBy !== false,
  };

  const res = await apiFetch(`/api/agents/${agentId}/publication`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to publish agent (${res.status})`);
  }

  return await res.json();
}

/**
 * Updates settings or status of an existing publication.
 */
export async function apiUpdateAgentPublication(agentId, updates) {
  if (!agentId) throw new Error('Agent ID is required');

  const payload = {};
  if (updates.status) payload.status = updates.status;
  if (updates.widgetMode) payload.widget_mode = updates.widgetMode;
  if (updates.theme) payload.theme = updates.theme;
  if (updates.primaryColor) payload.primary_color = updates.primaryColor;
  if (updates.agentTitle !== undefined) payload.agent_title = updates.agentTitle;
  if (updates.greetingMessage !== undefined) payload.greeting_message = updates.greetingMessage;
  if (updates.placeholderText !== undefined) payload.placeholder_text = updates.placeholderText;
  if (updates.widgetPosition) payload.widget_position = updates.widgetPosition;
  if (updates.allowedOrigins !== undefined) payload.allowed_origins = updates.allowedOrigins;
  if (updates.rateLimits !== undefined) payload.rate_limits = updates.rateLimits;
  if (updates.showPoweredBy !== undefined) payload.show_powered_by = updates.showPoweredBy;

  const res = await apiFetch(`/api/agents/${agentId}/publication`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to update publication (${res.status})`);
  }

  return await res.json();
}

/**
 * Rotates the publication token for an agent.
 * Immediately invalidates the old token and all active visitor sessions.
 * Returns the ONE-TIME raw plaintext new_publish_token.
 */
export async function apiRotatePublicationToken(agentId) {
  if (!agentId) throw new Error('Agent ID is required');

  const res = await apiFetch(`/api/agents/${agentId}/publication/rotate-token`, {
    method: 'POST',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to rotate publication token (${res.status})`);
  }

  return await res.json();
}

/**
 * Revokes an agent publication, completely disabling public access.
 */
export async function apiRevokeAgentPublication(agentId) {
  if (!agentId) throw new Error('Agent ID is required');

  const res = await apiFetch(`/api/agents/${agentId}/publication`, {
    method: 'DELETE',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to revoke publication (${res.status})`);
  }

  return await res.json();
}

// ─── Public Visitor API (Zero Owner Authentication) ─────────────────────────

/**
 * Resolves the public profile and appearance for a published agent.
 * Uses X-Publication-Token header. Zero token in URL.
 */
export async function apiGetPublicProfile(publishToken, customApiBase = '') {
  if (!publishToken) throw new Error('Publication token is required');
  const base = (customApiBase || API_BASE).replace(/\/+$/, '');

  const res = await fetch(`${base}/api/public/agents/profile`, {
    method: 'GET',
    headers: {
      'X-Publication-Token': publishToken.trim(),
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err) || `Profile request failed (${res.status})`;
    const error = new Error(detail);
    error.status = res.status;
    throw error;
  }

  return await res.json();
}

/**
 * Initiates an anonymous visitor session with synthetic guest identity.
 * Uses X-Publication-Token header. Zero token in URL.
 */
export async function apiCreateVisitorSession(publishToken, origin = '', customApiBase = '') {
  if (!publishToken) throw new Error('Publication token is required');
  const base = (customApiBase || API_BASE).replace(/\/+$/, '');

  const payload = origin ? { origin } : {};

  const res = await fetch(`${base}/api/public/agents/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Publication-Token': publishToken.trim(),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err) || `Visitor session creation failed (${res.status})`;
    const error = new Error(detail);
    error.status = res.status;
    throw error;
  }

  return await res.json();
}

/**
 * Executes a turn in isolated visitor execution mode.
 * Uses Authorization: Bearer <session_token> header. Zero token in URL.
 */
export async function apiExecutePublicRun(sessionToken, message, threadId = '', customApiBase = '') {
  if (!sessionToken) throw new Error('Visitor session token is required');
  const base = (customApiBase || API_BASE).replace(/\/+$/, '');

  const payload = {
    message: String(message || '').trim(),
    ...(threadId ? { thread_id: threadId } : {}),
  };

  const res = await fetch(`${base}/api/public/agents/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken.trim()}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err) || `Execution request failed (${res.status})`;
    const error = new Error(detail);
    error.status = res.status;
    throw error;
  }

  return await res.json();
}

/**
 * Retrieves conversation history for the visitor session's thread.
 * Uses Authorization: Bearer <session_token> header. Zero token in URL.
 */
export async function apiGetPublicThreadHistory(sessionToken, threadId, customApiBase = '') {
  if (!sessionToken) throw new Error('Visitor session token is required');
  if (!threadId) throw new Error('Thread ID is required');
  const base = (customApiBase || API_BASE).replace(/\/+$/, '');

  const res = await fetch(`${base}/api/public/agents/threads/${encodeURIComponent(threadId)}/messages`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${sessionToken.trim()}`,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err) || `Thread history request failed (${res.status})`;
    const error = new Error(detail);
    error.status = res.status;
    throw error;
  }

  return await res.json();
}

/**
 * User-friendly classification of public visitor error codes.
 */
export function classifyPublicError(statusCode, fallbackMsg = '') {
  switch (statusCode) {
    case 401:
      return 'Visitor session has expired. A new session is being created…';
    case 403:
      return 'Access denied: this website origin is not authorized to host this agent.';
    case 404:
      return 'Agent publication not found or token is invalid.';
    case 410:
      return 'This agent publication has been revoked and is no longer accessible.';
    case 423:
      return 'This agent publication is temporarily disabled by its owner.';
    case 429:
      return 'Daily or hourly turn limit reached. Please try again later.';
    default:
      return fallbackMsg || 'Agent service is temporarily unavailable. Please try again.';
  }
}

// ─── Embed Code Snippet Generator ───────────────────────────────────────────

/**
 * Generates embed code snippets (script tag, iframe, and standalone URL).
 * GUARANTEE: Never includes user JWTs, bearer headers, or secret keys.
 * Uses header-based loader and zero token in URLs.
 */
export function generateEmbedSnippets({ publishToken, settings = {}, baseUrl = '' }) {
  const host = baseUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://nova.meridian.com');
  const token = publishToken || '[YOUR_PUBLICATION_TOKEN]';
  const normalized = normalizePublishSettings(settings);
  const isDraft = token.startsWith('draft_');

  // Standalone hosted URL with styling parameters
  const queryParams = new URLSearchParams({
    mode: normalized.widgetMode,
    theme: normalized.theme,
    color: normalized.primaryColor.replace('#', ''),
  });

  if (normalized.agentTitle) {
    queryParams.set('title', normalized.agentTitle);
  }
  if (normalized.greetingMessage) {
    queryParams.set('greeting', normalized.greetingMessage);
  }

  const standaloneUrl = isDraft
    ? `${host}/embed/${token}?${queryParams.toString()}`
    : `${host}/embed`;

  // 1. Script Tag Loader (Web Component / floating widget loader)
  const scriptSnippet = isDraft
    ? `<!-- PREVIEW ONLY: Meridian Nova Agent Widget Prototype -->
<!-- Note: The loader script /widget.js is planned for a future release; this snippet illustrates integration schema. -->
<script
  src="${host}/widget.js"
  data-agent-token="${token}"
  data-color="${normalized.primaryColor}"
  data-position="${normalized.widgetPosition}"
  data-theme="${normalized.theme}"
  async>
</script>`
    : `<!-- Meridian Nova Agent Widget -->
<script
  src="${host}/widget.js"
  data-agent-token="${token}"
  data-color="${normalized.primaryColor}"
  data-position="${normalized.widgetPosition}"
  data-theme="${normalized.theme}"
  async>
</script>`;

  // 2. Responsive Inline iframe Embed
  const iframeSnippet = isDraft
    ? `<!-- PREVIEW ONLY: Meridian Nova Embedded Chat Panel Prototype -->
<iframe
  src="${standaloneUrl}"
  width="100%"
  height="640"
  style="border: 1px solid #E2E8F0; border-radius: 16px; max-width: 440px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.07);"
  allow="clipboard-write"
  title="${normalized.agentTitle || 'Meridian Nova Agent'}">
</iframe>`
    : `<!-- Meridian Nova Embedded Chat Panel -->
<iframe
  src="${standaloneUrl}"
  width="100%"
  height="640"
  style="border: 1px solid #E2E8F0; border-radius: 16px; max-width: 440px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.07);"
  allow="clipboard-write"
  title="${normalized.agentTitle || 'Meridian Nova Agent'}">
</iframe>`;

  return {
    standaloneUrl,
    scriptSnippet,
    iframeSnippet,
  };
}

export const MOCK_PREVIEW_MESSAGES = [
  {
    role: 'assistant',
    text: 'Hello! I am ready to help. What would you like to know?',
    timestamp: new Date(Date.now() - 60000).toISOString(),
  },
  {
    role: 'user',
    text: 'Can you show me an example of what you can do?',
    timestamp: new Date(Date.now() - 30000).toISOString(),
  },
  {
    role: 'assistant',
    text: 'This is a **live preview** of your agent widget. When published, external visitors will interact with your configured tools, intelligence pipelines, and brand theme here.\n\n- Real-time responses\n- Markdown formatting\n- Responsive on mobile & desktop',
    timestamp: new Date().toISOString(),
  },
];
