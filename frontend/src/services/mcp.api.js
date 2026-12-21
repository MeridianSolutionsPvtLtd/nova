// ─── MCP & Governed Capabilities API ─────────────────────────
// Frontend service layer for Model Context Protocol (MCP) server templates,
// user connections, remote inspection, dynamic tool selection, OAuth flows,
// Agent Builder capability catalog, and Human-In-The-Loop (HITL) tool executions.
//
// Router prefixes in backend:
//   • /api/mcp            (mcp_connections.py)
//   • /api/capabilities   (capabilities.py)
//   • /api/tool-executions (tool_executions.py)
//
// All requests flow through the Meridian backend via `apiFetch`. The browser
// NEVER connects directly to external MCP servers.
import { apiFetch, parseApiErrorDetail } from './http.js';
import {
  normalizeMcpTemplate,
  normalizeMcpConnection,
  normalizeMcpTool,
  isConnectionValidationFresh,
} from './mcp.normalize.js';

export {
  normalizeMcpTemplate,
  normalizeMcpConnection,
  normalizeMcpTool,
  compareSemver,
  collapseConnectionVersions,
  isConnectionValidationFresh,
} from './mcp.normalize.js';

/** 204 No Content safe JSON reader */
async function jsonOrEmpty(res) {
  if (res.status === 204) return { success: true };
  return res.json();
}

/** Validates that an identifier parameter is provided */
function assertIdentifier(value, paramName = 'identifier') {
  if (!value || typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid ${paramName}: a non-empty string identifier is required.`);
  }
  return value.trim();
}

// ─── MCP Templates ───────────────────────────────────────────
/**
 * Get pre-seeded MCP server templates (e.g. GitHub, Notion, Atlassian, Microsoft Learn, Google Drive).
 * GET /api/mcp/templates
 */
export async function apiGetMcpTemplates() {
  const res = await apiFetch('/api/mcp/templates');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch MCP templates (${res.status})`);
  }
  const data = await res.json();
  const rawList = Array.isArray(data) ? data : (data?.items || data?.templates || []);
  const normalized = rawList.map(normalizeMcpTemplate).filter(Boolean);
  return { items: normalized };
}

// ─── User Connections ────────────────────────────────────────
/**
 * List all MCP server connections established by the current user.
 * GET /api/mcp/connections
 */
export async function apiGetMcpConnections() {
  const res = await apiFetch('/api/mcp/connections');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch MCP connections (${res.status})`);
  }
  const data = await res.json();
  const rawList = Array.isArray(data) ? data : (data?.items || data?.connections || []);
  const normalized = rawList.map(normalizeMcpConnection).filter(Boolean);
  return { items: normalized };
}

/**
 * Retrieve one specific user MCP connection by connection_id and version.
 * GET /api/mcp/connections/{connection_id}/{version}
 */
export async function apiGetMcpConnection(connectionId, version = '1.0.0') {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}`;
  const res = await apiFetch(path);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch connection details (${res.status})`);
  }
  const data = await res.json();
  return normalizeMcpConnection(data);
}

// ─── MCP Server Inspection ───────────────────────────────────
/**
 * Inspect a remote streamable HTTP MCP server authentication requirements.
 * Note: Inspect probe determines auth mode and requirements; it does not return tools.
 * POST /api/mcp/inspect
 * @param {Object|string} payload { endpoint } or endpoint string
 */
export async function apiInspectMcpServer(payload) {
  const endpoint = typeof payload === 'string' ? payload : payload?.endpoint;
  const safeEndpoint = assertIdentifier(endpoint, 'endpoint');
  const res = await apiFetch('/api/mcp/inspect', {
    method: 'POST',
    body: JSON.stringify({ endpoint: safeEndpoint }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `MCP server inspection failed (${res.status})`);
  }
  return res.json();
}

// ─── Create MCP Connection (Direct / Non-OAuth) ──────────────
/**
 * Connect a new MCP server or template instance (no-auth, API key, Bearer token).
 * For OAuth 2.0 connections, use `apiStartMcpOAuth` instead.
 * POST /api/mcp/connections
 * @param {Object} payload { name, template_ref?, endpoint?, authentication_mode?, credential? }
 */
export async function apiCreateMcpConnection(payload) {
  const name = assertIdentifier(payload?.name, 'name');
  const body = { name };

  if (payload?.template_ref) {
    body.template_ref = {
      capability_id: assertIdentifier(payload.template_ref.capability_id, 'template_ref.capability_id'),
      version: payload.template_ref.version || '1.0.0',
    };
  }
  if (payload?.endpoint) {
    body.endpoint = String(payload.endpoint).trim();
  }
  if (payload?.authentication_mode) {
    body.authentication_mode = payload.authentication_mode;
  }
  if (payload?.credential) {
    body.credential = String(payload.credential);
  }

  const res = await apiFetch('/api/mcp/connections', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to create MCP connection (${res.status})`);
  }
  const result = await res.json();
  if (result?.connection) {
    result.connection = normalizeMcpConnection(result.connection);
  }
  if (result?.validation?.tools) {
    result.validation.tools = result.validation.tools.map(normalizeMcpTool);
  }
  return result;
}

// ─── Select Active Tools ─────────────────────────────────────
/**
 * Promote discovered tools into the owned catalog for agent assignment.
 * POST /api/mcp/connections/{connection_id}/{version}/tools
 * @param {string} connectionId
 * @param {string} version
 * @param {string[]} toolNames
 */
export async function apiSelectMcpTools(connectionId, version = '1.0.0', toolNames = []) {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');

  if (!Array.isArray(toolNames) || toolNames.length === 0) {
    throw new Error('Select at least one MCP tool before saving (backend requires min_length=1).');
  }

  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}/tools`;
  const res = await apiFetch(path, {
    method: 'POST',
    body: JSON.stringify({ selected_tool_names: toolNames }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to update tool selection (${res.status})`);
  }
  return res.json();
}

// ─── Update Tools for an Existing Connection ─────────────────
// Active MCP connection versions are immutable (backend: set_owned_mcp_allowed_tools
// rejects non-draft versions with 409). Updating the tool set is therefore:
//   1. POST /connections/{id}/{version}/versions         → draft successor (empty allow-list)
//   2. GET  /connections/{id}/{version}/discovered-tools → remote tools + `selected` flags
//   3. POST /connections/{id}/{newVersion}/tools         → select (min 1), activates successor

/**
 * Create a draft successor version of an active connection.
 * POST /api/mcp/connections/{connection_id}/{version}/versions
 * @returns {Promise<{connection: Object}>} normalized successor connection (status: draft)
 */
export async function apiCreateMcpConnectionVersion(connectionId, version) {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}/versions`;
  const res = await apiFetch(path, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to create a new connection version (${res.status})`);
  }
  const data = await res.json();
  return { ...data, connection: normalizeMcpConnection(data?.connection) };
}

/**
 * Rediscover remote tools for a connection version, with the saved selection state.
 * GET /api/mcp/connections/{connection_id}/{version}/discovered-tools
 * Does not change activation state on the backend.
 * @returns {Promise<{connection_id: string, version: string, status: string, tools: Object[]}>}
 */
export async function apiGetDiscoveredMcpTools(connectionId, version) {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}/discovered-tools`;
  const res = await apiFetch(path);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to discover tools for this connection (${res.status})`);
  }
  const data = await res.json();
  const tools = Array.isArray(data?.tools) ? data.tools.map(normalizeMcpTool).filter(Boolean) : [];
  return { ...data, tools };
}

/**
 * Update the selected tools of an existing connection (the "Update" action).
 * Never calls the create-connection endpoint.
 *
 * `toolNames` is the COMPLETE desired selection (remote tool names). The backend
 * successor starts with an empty allow-list, so retained tools must be re-sent.
 *
 * Backend validation lifecycle contract:
 * 1. An active source connection must have a recent, healthy probe (<= 900s).
 *    If missing or stale, it must pass connection validation first.
 *    If validation fails, we stop before creating any successor draft.
 * 2. Create the draft successor version (e.g. 1.0.0 -> 1.0.1) using the version-creation endpoint.
 *    A successor is created with `runtime_health: None` by backend design.
 * 3. The successor draft version itself must pass connection validation before
 *    its tools can be reviewed and selected (backend `select_tools` enforces
 *    `require_recent_healthy_validation` during remote discovery).
 * 4. Submit the complete desired tool selection to the successor draft.
 * 5. If partial failure occurs after draft creation, `err.draftVersion` is attached
 *    so retry calls reuse the existing draft rather than creating duplicate versions.
 *
 * @param {string} connectionId
 * @param {string} sourceVersion  version currently shown to the user
 * @param {string} sourceStatus   status of that version ('active' | 'draft' | ...)
 * @param {string[]} toolNames    complete desired selection (min 1, backend contract)
 * @param {Object} [options]
 * @param {Object} [options.connection] connection record for checking validation freshness
 * @param {string} [options.draftVersion] reuse an existing draft successor (retry after partial failure)
 * @param {Function} [options.onProgress] progress reporting callback ({ phase, message })
 * @returns {Promise<{connection_id: string, version: string, tools: Object[], next_action: string}>}
 */
export async function apiUpdateMcpConnectionTools(
  connectionId,
  sourceVersion,
  sourceStatus,
  toolNames = [],
  options = {},
) {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(sourceVersion, 'version');
  const names = Array.from(new Set((toolNames || []).filter(Boolean)));
  if (names.length === 0) {
    throw new Error('Select at least one tool. The backend does not allow a connection with no selected tools.');
  }

  const { connection, onProgress } = options;
  const isDraftSource = String(sourceStatus || '').toLowerCase() === 'draft';

  // ── Step 1: Ensure active source connection has a fresh healthy validation probe ──
  if (!isDraftSource) {
    const isFresh = isConnectionValidationFresh(connection);
    if (!isFresh) {
      onProgress?.({
        phase: 'validating_source',
        message: 'Validating MCP server connection...',
      });
      try {
        await apiValidateMcpConnection(safeId, safeVersion);
      } catch (valErr) {
        const err = new Error(
          `Connection validation failed: ${valErr.message}. Verify that the MCP server is reachable and credentials are valid before updating tools.`
        );
        err.phase = 'validation';
        throw err;
      }
    }
  }

  // ── Step 2: Create exactly one successor draft or reuse existing draft ──
  let targetVersion = safeVersion;
  if (!isDraftSource) {
    targetVersion = options.draftVersion || null;
    if (!targetVersion) {
      onProgress?.({
        phase: 'creating_version',
        message: 'Creating new connection version...',
      });
      try {
        const created = await apiCreateMcpConnectionVersion(safeId, safeVersion);
        targetVersion = created?.connection?.version;
        if (!targetVersion) {
          throw new Error('The backend did not return the new connection version.');
        }
      } catch (createErr) {
        const err = new Error(`Failed to create connection version: ${createErr.message}`);
        err.phase = 'version_creation';
        throw err;
      }
    }
  }

  // ── Step 3: Validate the target version before selecting tools ──
  // Successor versions start with runtime_health: None, which causes select_tools
  // to fail with 409 Conflict: "MCP server must pass connection validation first".
  // Validating the target version establishes fresh runtime_health so select_tools succeeds.
  // For a draft source that was already verified fresh, re-validation is skipped.
  const targetNeedsValidation = targetVersion !== safeVersion || !isConnectionValidationFresh(connection);
  if (targetNeedsValidation) {
    onProgress?.({
      phase: 'validating_target',
      message: 'Validating new version with MCP server...',
    });
    try {
      await apiValidateMcpConnection(safeId, targetVersion);
    } catch (valErr) {
      const err = new Error(`Validation of new connection version failed: ${valErr.message}`);
      err.phase = 'validation';
      if (targetVersion !== safeVersion) {
        err.draftVersion = targetVersion;
      }
      throw err;
    }
  }

  // ── Step 4: Submit complete tool selection to the validated target version ──
  onProgress?.({
    phase: 'updating_tools',
    message: 'Saving tool selection and activating...',
  });
  try {
    const result = await apiSelectMcpTools(safeId, targetVersion, names);
    return {
      ...result,
      createdVersion: targetVersion !== safeVersion ? targetVersion : null,
    };
  } catch (selectErr) {
    const err = new Error(`Failed to update tool selection: ${selectErr.message}`);
    err.phase = 'tool_selection';
    if (targetVersion !== safeVersion) {
      err.draftVersion = targetVersion;
    }
    throw err;
  }
}

// ─── Validate Connection ─────────────────────────────────────
/**
 * Test connectivity, credentials, and schema against the live MCP server.
 * Returns health status and discovered tool previews.
 * POST /api/mcp/connections/{connection_id}/{version}/validate
 * @param {string} connectionId
 * @param {string} version
 */
export async function apiValidateMcpConnection(connectionId, version = '1.0.0') {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}/validate`;
  const res = await apiFetch(path, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Connection validation failed (${res.status})`);
  }
  const data = await res.json();
  if (data?.tools && Array.isArray(data.tools)) {
    data.tools = data.tools.map(normalizeMcpTool);
  }
  return data;
}

// ─── Reconnect Connection ────────────────────────────────────
/**
 * Update credential and re-validate an existing MCP connection.
 * POST /api/mcp/connections/{connection_id}/{version}/reconnect
 * @param {string} connectionId
 * @param {string} version
 * @param {Object|string} payload { credential } or credential string
 */
export async function apiReconnectMcpConnection(connectionId, version = '1.0.0', payload = {}) {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const credential = typeof payload === 'string' ? payload : (payload?.credential || '');
  if (!credential || !String(credential).trim()) {
    throw new Error('A replacement credential is required to reconnect this MCP server.');
  }

  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}/reconnect`;
  const res = await apiFetch(path, {
    method: 'POST',
    body: JSON.stringify({ credential: String(credential) }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to reconnect MCP server (${res.status})`);
  }
  return res.json();
}

// ─── Delete Connection ───────────────────────────────────────
/**
 * Disconnect an MCP server, delete stored credentials, and archive associated tools.
 * DELETE /api/mcp/connections/{connection_id}/{version}
 * @param {string} connectionId
 * @param {string} version
 */
export async function apiDeleteMcpConnection(connectionId, version = '1.0.0') {
  const safeId = assertIdentifier(connectionId, 'connection_id');
  const safeVersion = assertIdentifier(version, 'version');
  const path = `/api/mcp/connections/${encodeURIComponent(safeId)}/${encodeURIComponent(safeVersion)}`;
  const res = await apiFetch(path, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to delete MCP connection (${res.status})`);
  }
  return jsonOrEmpty(res);
}

// ─── OAuth Flow ──────────────────────────────────────────────
/**
 * Initiate dynamic OAuth 2.1 flow to obtain an authorization URL.
 * POST /api/mcp/oauth/start
 * @param {Object} payload { name, endpoint?, template_ref?, client_id?, client_secret?, token_endpoint_auth_method?, scopes? }
 */
export async function apiStartMcpOAuth(payload) {
  const name = assertIdentifier(payload?.name, 'name');
  const body = { name };

  if (payload?.template_ref) {
    body.template_ref = {
      capability_id: assertIdentifier(payload.template_ref.capability_id, 'template_ref.capability_id'),
      version: payload.template_ref.version || '1.0.0',
    };
  }
  if (payload?.endpoint) {
    body.endpoint = String(payload.endpoint).trim();
  }
  if (payload?.client_id) {
    body.client_id = String(payload.client_id).trim();
  }
  if (payload?.client_secret) {
    body.client_secret = String(payload.client_secret);
  }
  if (payload?.token_endpoint_auth_method) {
    body.token_endpoint_auth_method = payload.token_endpoint_auth_method;
  }
  if (Array.isArray(payload?.scopes) && payload.scopes.length > 0) {
    body.scopes = payload.scopes;
  }

  const res = await apiFetch('/api/mcp/oauth/start', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to start MCP OAuth flow (${res.status})`);
  }
  return res.json();
}

/**
 * Complete OAuth callback (if called from browser redirect or query params).
 * GET /api/mcp/oauth/callback?state=...&code=...
 * @param {Object} params { state, code?, iss?, error? }
 */
export async function apiCompleteMcpOAuth({ state, code, iss, error } = {}) {
  const safeState = assertIdentifier(state, 'state');
  const params = new URLSearchParams();
  params.set('state', safeState);
  if (code) params.set('code', code);
  if (iss) params.set('iss', iss);
  if (error) params.set('error', error);

  const res = await apiFetch(`/api/mcp/oauth/callback?${params.toString()}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to complete MCP OAuth flow (${res.status})`);
  }
  const result = await res.json();
  if (result?.connection) {
    result.connection = normalizeMcpConnection(result.connection);
  }
  return result;
}

// ─── Builder Tool Catalog ────────────────────────────────────
/**
 * Retrieve all active native and connected MCP tools formatted for Agent Builder.
 * GET /api/capabilities/builder/tools
 */
export async function apiGetBuilderTools() {
  const res = await apiFetch('/api/capabilities/builder/tools');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch builder tools (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data) ? data : (data?.items || data?.tools || []);
}

// ─── Tool Execution & Human-In-The-Loop (HITL) ───────────────
/**
 * Get execution record and parameters for a tool execution.
 * GET /api/tool-executions/{execution_id}
 * @param {string} executionId
 */
export async function apiGetToolExecution(executionId) {
  const safeId = assertIdentifier(executionId, 'execution_id');
  const path = `/api/tool-executions/${encodeURIComponent(safeId)}`;
  const res = await apiFetch(path);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to fetch tool execution (${res.status})`);
  }
  return res.json();
}

/**
 * Submit Human-In-The-Loop approval decision (approved / rejected).
 * POST /api/tool-executions/{execution_id}/approval
 * @param {string} executionId
 * @param {'approved' | 'rejected'} decision
 * @param {string} reason
 */
export async function apiSubmitToolApproval(executionId, decision, reason = '') {
  const safeId = assertIdentifier(executionId, 'execution_id');
  const path = `/api/tool-executions/${encodeURIComponent(safeId)}/approval`;
  const body = { decision };
  if (reason && typeof reason === 'string' && reason.trim()) {
    body.reason = reason.trim();
  }
  const res = await apiFetch(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to submit tool approval (${res.status})`);
  }
  return res.json();
}

/**
 * Resume a previously approved tool execution to produce the final output.
 * POST /api/tool-executions/{execution_id}/resume
 * @param {string} executionId
 */
export async function apiResumeToolExecution(executionId) {
  const safeId = assertIdentifier(executionId, 'execution_id');
  const path = `/api/tool-executions/${encodeURIComponent(safeId)}/resume`;
  const res = await apiFetch(path, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || `Failed to resume tool execution (${res.status})`);
  }
  return res.json();
}

/** Guided Microsoft setup uses Nova auth; browser never receives MCP/MS tokens. */
export async function apiMicrosoftMcpSetup(connectionId, version, action = 'metadata', body = {}) {
  if (!['metadata', 'start', 'status'].includes(action)) throw new Error('Invalid setup action');
  const path = `/api/mcp/connections/${encodeURIComponent(assertIdentifier(connectionId))}/${encodeURIComponent(assertIdentifier(version))}/microsoft-setup`;
  const res = await apiFetch(action === 'metadata' ? path : `${path}/${action}`, action === 'metadata' ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  // Guided setup is optional: a backend without the endpoint means "not supported",
  // so the panel stays hidden instead of showing an error on every MCP connection.
  if (action === 'metadata' && res.status === 404) return { supported: false };
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(error) || `Microsoft setup failed (${res.status})`);
  }
  return res.json();
}
