// ─── Dynamic Agent API ─────────────────────────────────
// CRUD, config (DNA), run, context/history, file upload, and exports for the
// dynamic-agent platform. Router prefix VERIFIED as `/api/agents`
// (Agent-Integration/routers/agents.py + agent_files.py), so every path carries
// `/api` — see config/env.js for the convention.
//
// Confirmed routes: POST /preview, POST /blueprint, GET "" (list), GET/PATCH/
// DELETE /{id}, POST /{id}/run, GET /{id}/threads[/{tid}/messages],
// POST /{id}/run-file, GET/PATCH /{id}/config, DELETE /{id}/history,
// GET /{id}/context, GET /{id}/blackboard, GET /{id}/sub-agent-histories,
// GET /{id}/export; and POST /files (agent_files.py).
//
// TODO(agent-integration): endpoints marked below reach the real route but their
// request/response SHAPE differs from what Playground historically sent (this
// app was built against a different agent API). These are reconciled in the
// agent-integration phase against the live backend with a session token; the
// paths here are already correct.
import { API_BASE } from '../config/env.js';
import {
  apiFetch,
  getAccessToken,
  getRefreshToken,
  refreshAccessToken,
  downloadAuthenticatedFile,
  parseApiErrorDetail,
  extractDailyFileRemaining,
  emitDailyFileRemaining,
} from './http.js';

/** DELETE/204-safe JSON reader: 204 (No Content) has no body to parse. */
async function jsonOrEmpty(res) {
  if (res.status === 204) return { success: true };
  return res.json();
}

// ─── Agent CRUD ────────────────────────────────────────
/**
 * A server crash can reach the browser as a bare "Failed to fetch" (the error
 * response lacks CORS headers). Ask the health route which situation this is.
 */
async function explainUnreadableFailure() {
  try {
    await fetch(`${API_BASE.replace(/\/api$/, '')}/api/health`, {
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return 'Can’t reach the server. Check that the backend is running, then try again.';
  }
  return 'The server is running but couldn’t generate this agent. The usual cause is that no AI model is configured or reachable; the backend log has the exact error.';
}

export async function apiPreviewAgent(query, name) {
  let res;
  try {
    res = await apiFetch('/api/agents/preview', {
      method: 'POST',
      body: JSON.stringify({ query, name }),
    });
  } catch (err) {
    // fetch() reports network and CORS failures as TypeError; keep other errors as they are
    if (err instanceof TypeError) throw new Error(await explainUnreadableFailure(), { cause: err });
    throw err;
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Failed to generate preview');
  }

  return await res.json();
}

// TODO(agent-integration): backend create route is POST /api/agents/blueprint
// (201). Verify it accepts this {blueprint|query|name} body (vs. requiring a
// full previewed blueprint) and what it returns.
export async function apiCreateAgent(query = null, name = null, blueprint = null) {
  const body = {};
  if (blueprint) body.blueprint = blueprint;
  if (query) body.query = query;
  if (name) body.name = name;

  console.log("Creating agent with payload:", body);

  const res = await apiFetch('/api/agents/blueprint', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    console.error("Agent creation error detail:", errData);

    // Construct a readable error message from FastAPI's detail structure
    let errorMessage = "Failed to create agent";
    if (typeof errData.detail === 'string') {
      errorMessage = errData.detail;
    } else if (Array.isArray(errData.detail)) {
      // Handle FastAPI validation error list
      errorMessage = errData.detail.map(d => `${d.loc.join('.')}: ${d.msg}`).join('; ');
    } else if (errData.detail) {
      errorMessage = JSON.stringify(errData.detail);
    }

    throw new Error(errorMessage);
  }

  return await res.json();
}

export async function apiDeleteAgent(agentId) {
  const res = await apiFetch(`/api/agents/${agentId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete agent');
  return jsonOrEmpty(res); // backend returns 204 No Content
}

export async function apiClearAgentHistory(agentId) {
  const res = await apiFetch(`/api/agents/${agentId}/history`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to clear agent history');
  return jsonOrEmpty(res);
}

export async function apiListAgents() {
  // Backend: GET /api/agents returns a bare list[AgentResponse]. Tolerate both a
  // bare array and a legacy {agents: [...]} envelope.
  const res = await apiFetch('/api/agents');
  if (!res.ok) throw new Error('Failed to fetch agents');
  const data = await res.json();
  if (Array.isArray(data)) return data;
  return data.agents || [];
}


// ─── Microsoft Teams Integration ─────────────────────



export async function apiConnectAgentToTeams(agentId, replaceExisting = false) {
  if (!agentId) {
    throw new Error('Agent ID is required');
  }

  const res = await apiFetch(
    `/api/agents/${encodeURIComponent(agentId)}/teams/connect`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        replace_existing: replaceExisting,
      }),
    }
  );

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : data.detail?.message ||
          `Failed to connect agent to Microsoft Teams (${res.status})`
    );

    error.status = res.status;
    error.detail = data.detail;
    error.response = data;

    throw error;
  }

  if (!data.authorization_url) {
    throw new Error('Microsoft authorization URL was not returned');
  }

  return data;
}

export async function apiDisconnectAgentFromTeams(agentId) {
  if (!agentId) {
    throw new Error('Agent ID is required');
  }

  const res = await apiFetch(
    `/api/agents/${encodeURIComponent(agentId)}/teams/disconnect`,
    {
      method: 'POST',
    }
  );

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : data.detail?.message ||
          `Failed to disconnect agent from Microsoft Teams (${res.status})`
    );

    error.status = res.status;
    error.detail = data.detail;
    error.response = data;

    throw error;
  }

  return data;
}

// TODO(agent-integration): no dedicated rename route; backend is PATCH
// /api/agents/{id} (general update → AgentResponse). Verify it accepts {name}.
export async function apiUpdateAgentName(agentId, name) {
  const res = await apiFetch(`/api/agents/${agentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error('Failed to update agent name');
  return await res.json();
}

// ─── Agent Config (Fine-Tuning DNA) ───────────────────
export const ALLOWED_AGENT_CONFIG_FIELDS = [
  'name',
  'description',
  'domain',
  'user_intent',
  'system_prompt',
  'tools',
  'tool_refs',
  'tool_governance',
  'crew_roles',
  'validator_config',
  'executor_policy',
];

/**
 * Normalizes and sanitizes the agent config update payload according to
 * the backend contract in AI-Arena/services/agent_service.py.
 * Strips read-only fields (status, supports_files, tool_metadata, agent_id, etc.)
 * and ensures 1:1 synchronization between tools, tool_refs, tool_governance, and crew_roles.
 */
export function buildAgentConfigPayload(rawConfig) {
  if (!rawConfig || typeof rawConfig !== 'object') {
    throw new Error('Agent configuration must be an object');
  }

  // If payload is wrapped in { config: { ... } }, unwrap it
  const source = rawConfig.config && typeof rawConfig.config === 'object'
    ? rawConfig.config
    : rawConfig;

  const payload = {};

  ALLOWED_AGENT_CONFIG_FIELDS.forEach((field) => {
    if (field in source && source[field] !== undefined) {
      payload[field] = source[field];
    }
  });

  // Ensure name is clean string if provided
  if ('name' in payload && payload.name !== undefined) {
    payload.name = String(payload.name || '').trim();
  }

  // Ensure system_prompt is clean string if provided
  if ('system_prompt' in payload && payload.system_prompt !== undefined && payload.system_prompt !== null) {
    payload.system_prompt = String(payload.system_prompt || '').trim();
  }

  // Ensure tools is a unique array of non-empty strings
  if ('tools' in payload && Array.isArray(payload.tools)) {
    payload.tools = Array.from(new Set(payload.tools.filter(Boolean).map(t => String(t).trim())));
  }

  const selectedTools = Array.isArray(payload.tools) ? payload.tools : null;

  // Tool governance and crew roles consistency
  if (selectedTools !== null) {
    const toolSet = new Set(selectedTools);

    // Synchronize tool_refs: Every tool in selectedTools must have exactly one active version reference
    const rawRefs = Array.isArray(payload.tool_refs) ? payload.tool_refs : [];
    const refMap = new Map();
    rawRefs.forEach(ref => {
      const toolId = ref?.tool_id || ref?.id || ref?.name;
      if (toolId && toolSet.has(toolId)) {
        refMap.set(toolId, String(ref.version || '1.0.0'));
      }
    });

    payload.tool_refs = selectedTools.map(toolId => ({
      tool_id: toolId,
      version: refMap.get(toolId) || '1.0.0',
    }));

    // Tool governance: may only reference tools selected in the blueprint
    if ('tool_governance' in payload && payload.tool_governance && typeof payload.tool_governance === 'object') {
      const cleanGov = {};
      Object.entries(payload.tool_governance).forEach(([toolId, policy]) => {
        if (toolSet.has(toolId) && policy && typeof policy === 'object') {
          cleanGov[toolId] = policy;
        }
      });
      payload.tool_governance = cleanGov;
    }

    // Crew roles: assigned_tools may only use blueprint tools
    if ('crew_roles' in payload && Array.isArray(payload.crew_roles)) {
      payload.crew_roles = payload.crew_roles.map(role => {
        if (!role || typeof role !== 'object') return role;
        const assigned = Array.isArray(role.assigned_tools)
          ? role.assigned_tools.filter(t => toolSet.has(t))
          : [];
        return {
          ...role,
          assigned_tools: assigned,
        };
      });
    }
  }

  return payload;
}

export async function apiGetAgentConfig(agentId) {
  if (!agentId || typeof agentId !== 'string' || !agentId.trim()) {
    throw new Error('Invalid agentId: a non-empty string is required');
  }
  const safeId = encodeURIComponent(agentId.trim());
  const res = await apiFetch(`/api/agents/${safeId}/config`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = err?.detail || err?.message || `Failed to fetch agent config (${res.status})`;
    throw new Error(message);
  }
  return await res.json();
}

export async function apiUpdateAgentConfig(agentId, config) {
  if (!agentId || typeof agentId !== 'string' || !agentId.trim()) {
    throw new Error('Invalid agentId: a non-empty string is required');
  }
  const safeId = encodeURIComponent(agentId.trim());
  const cleanPayload = buildAgentConfigPayload(config);

  const res = await apiFetch(`/api/agents/${safeId}/config`, {
    method: 'PATCH',
    body: JSON.stringify(cleanPayload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = err?.detail || err?.message || `Failed to update agent config (${res.status})`;
    throw new Error(message);
  }
  return await res.json();
}

// ─── Chat / Run Agent ──────────────────────────────────
export async function apiRunAgent(
  agentId,
  queryOrMessage,
  conversationHistory = '',
  threadId = null,
  traceId = null,
  fileIds = [],
  chatId = null
) {
  const message = typeof queryOrMessage === 'object'
    ? (queryOrMessage.message || queryOrMessage.query || queryOrMessage.text || '')
    : (queryOrMessage || '');

  const effectiveThreadId = typeof queryOrMessage === 'object'
    ? (queryOrMessage.thread_id || threadId)
    : threadId;

  const effectiveChatId = typeof queryOrMessage === 'object'
    ? (queryOrMessage.chat_id || chatId)
    : chatId;

  const effectiveFileIds = typeof queryOrMessage === 'object'
    ? (queryOrMessage.file_ids || fileIds)
    : fileIds;

  const body = {
    message: String(message).trim() || 'Execute default task',
    thread_id: effectiveThreadId || null,
  };

  if (effectiveChatId) {
    body.chat_id = effectiveChatId;
  }

  if (effectiveFileIds && effectiveFileIds.length > 0) {
    body.file_ids = effectiveFileIds;
  }

  const payload = {};
  if (traceId) payload.trace_id = traceId;
  if (conversationHistory) payload.conversation_history = conversationHistory;
  if (typeof queryOrMessage === 'object' && queryOrMessage.payload) {
    Object.assign(payload, queryOrMessage.payload);
  }
  if (Object.keys(payload).length > 0) {
    body.payload = payload;
  }

  const res = await apiFetch(`/api/agents/${encodeURIComponent(agentId)}/run`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err);
    const error = new Error(detail || `Agent execution failed (${res.status})`);
    error.status = res.status;
    error.detail = detail;
    throw error;
  }

  return await res.json();
}

// ─── Context / History ─────────────────────────────────
export async function apiGetAgentContext(agentId, limit = 60) {
  const res = await apiFetch(`/api/agents/${agentId}/context?limit=${limit}`);
  if (!res.ok) throw new Error('Failed to fetch agent context');
  return await res.json();
}

export async function apiGetSubAgentHistories(agentId) {
  // Backend path uses hyphens: /sub-agent-histories (not /sub_agent_histories).
  const res = await apiFetch(`/api/agents/${agentId}/sub-agent-histories`);
  if (!res.ok) throw new Error('Failed to fetch sub-agent histories');
  return await res.json();
}

// ─── Export ────────────────────────────────────────────
// TODO(agent-integration): backend exposes a single GET /api/agents/{id}/export
// (format via query). Confirm the supported `format` values and the exe
// download-token flow below against the live backend.
/** Fast: agent blueprint JSON — use with runner_stub.py + .env on the user's machine. */
export async function apiExportAgentBlueprint(agentId) {
  return downloadAuthenticatedFile(
    `/api/agents/${encodeURIComponent(agentId)}/export?format=blueprint`,
    `agent_${agentId}_blueprint.json`
  );
}

/**
 * Recommended: portable ZIP (agent.json + runner_stub.py + README). Fast, small file.
 */
export async function apiExportAgentZip(agentId) {
  return downloadAuthenticatedFile(
    `/api/agents/${encodeURIComponent(agentId)}/export?format=zip`,
    `agent_${agentId}_portable.zip`
  );
}

/**
 * Customer download: thin Windows .exe with agent id/name + API URL.
 * It logs in and calls the hosted backend, so framework code is not shipped.
 */
export async function apiExportAgentExe(agentId) {
  const token = getAccessToken();
  let res = await fetch(
    `${API_BASE}/api/agents/${encodeURIComponent(agentId)}/export?format=exe`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} }
  );

  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await fetch(
        `${API_BASE}/api/agents/${encodeURIComponent(agentId)}/export?format=exe`,
        { headers: { Authorization: `Bearer ${getAccessToken()}` } }
      );
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Export failed (${res.status})`);
  }

  const data = await res.json();
  if (!data.download_token) {
    throw new Error(data.message || 'Export did not return a download link.');
  }

  const fileUrl = `${API_BASE}${data.download_url || `/api/agents/export/file?token=${encodeURIComponent(data.download_token)}`}`;
  window.location.assign(fileUrl);
  return data;
}

// ─── File Upload & Management ─────────────────────────
// Backend routes (routers/agent_files.py):
// POST   /api/agents/files
// GET    /api/agents/files/{file_id}
// DELETE /api/agents/files/{file_id}
// POST   /api/agents/files/{file_id}/reindex
/**
 * Batch upload one or more files to POST /api/agents/files.
 * Appends all files under the `files` field in a single FormData, along with
 * `chat_id` and/or `thread_id` when available.
 */
export async function apiUploadFile(fileOrFiles, options = {}) {
  const { chatId, chat_id, threadId, thread_id } = options || {};
  const effectiveChatId = chatId || chat_id || null;
  const effectiveThreadId = threadId || thread_id || null;

  const fileList = Array.isArray(fileOrFiles)
    ? fileOrFiles
    : (typeof FileList !== 'undefined' && fileOrFiles instanceof FileList)
      ? Array.from(fileOrFiles)
      : fileOrFiles
        ? [fileOrFiles]
        : [];

  const cleanPath = API_BASE.endsWith('/api') ? '/agents/files' : '/api/agents/files';

  // Rebuild FormData on each attempt — body cannot be retried after a failed request in all cases.
  const postUpload = () => {
    const formData = new FormData();
    for (const f of fileList) {
      if (f) formData.append('files', f);
    }
    if (effectiveChatId) {
      formData.append('chat_id', String(effectiveChatId));
    }
    if (effectiveThreadId) {
      formData.append('thread_id', String(effectiveThreadId));
    }
    const token = getAccessToken();
    return fetch(`${API_BASE}${cleanPath}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
  };

  let res = await postUpload();

  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await postUpload();
    }
  }

  const remaining = extractDailyFileRemaining(res);
  if (remaining !== null) {
    emitDailyFileRemaining(remaining);
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err);
    if (res.status === 429 && remaining === null && detail && /quota/i.test(detail)) {
      emitDailyFileRemaining(0);
    }
    const error = new Error(detail || `Upload failed (${res.status})`);
    error.status = res.status;
    error.detail = detail;
    throw error;
  }

  return res.json();
}

export async function apiDeleteAgentFile(fileId) {
  if (!fileId) return null;
  const res = await apiFetch(`/api/agents/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err);
    throw new Error(detail || `Delete failed (${res.status})`);
  }
  return jsonOrEmpty(res);
}

export async function apiGetAgentFile(fileId) {
  if (!fileId) return null;
  const res = await apiFetch(`/api/agents/files/${encodeURIComponent(fileId)}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err);
    throw new Error(detail || `Failed to get file (${res.status})`);
  }
  return res.json();
}

export async function apiReindexAgentFile(fileId) {
  if (!fileId) return null;
  const res = await apiFetch(`/api/agents/files/${encodeURIComponent(fileId)}/reindex`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = parseApiErrorDetail(err);
    throw new Error(detail || `Failed to reindex file (${res.status})`);
  }
  return res.json();
}
