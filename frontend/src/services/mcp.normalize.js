/**
 * ─── MCP Normalization Utilities ──────────────────────────────
 * Provides a canonical normalization boundary between backend
 * responses (from FastAPI / CapabilityCatalog / MongoDB) and
 * frontend components in Meridian – Nova.
 */

/**
 * Normalizes an MCP template record from GET /api/mcp/templates
 *
 * Backend schema projection:
 * {
 *   capability_id: string,
 *   version: string,
 *   name: string,
 *   description: string,
 *   tags: string[],
 *   spec: {
 *     category: string,
 *     icon: string,
 *     documentation_url: string,
 *     setup_fields: Array<{ key: string, label: string, field_type: string, placeholder?: string }>,
 *     setup_instructions: string[],
 *     authentication: { mode: 'none' | 'oauth2' | 'api_key' | 'bearer_token' },
 *     trust_level: string,
 *     maturity: string,
 *     endpoint_ref?: string
 *   }
 * }
 */
export function normalizeMcpTemplate(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const spec = raw.spec || {};
  const auth = spec.authentication || raw.authentication || {};
  const capabilityId = raw.capability_id || raw.id || '';

  // Auth mode: Authoritative backend mode ('oauth2', 'none', 'api_key', 'bearer_token')
  const authMode = (
    auth.mode ||
    raw.auth_mode ||
    raw.auth_type ||
    'none'
  ).toLowerCase();

  // Normalize setup fields: backend uses `key`, `label`, `field_type`, `placeholder`
  const rawFields = Array.isArray(spec.setup_fields)
    ? spec.setup_fields
    : Array.isArray(raw.setup_fields)
    ? raw.setup_fields
    : [];

  const setupFields = rawFields.map((f) => {
    const key = f.key || f.name || '';
    const fieldType = f.field_type || f.type || 'text';
    const isSecret = (
      f.secret === true ||
      fieldType === 'secret' ||
      fieldType === 'password' ||
      key.toLowerCase().includes('secret') ||
      key.toLowerCase().includes('token') ||
      key.toLowerCase().includes('key')
    );

    return {
      key,
      name: key, // alias for legacy components
      label: f.label || key,
      field_type: fieldType,
      type: fieldType, // alias
      placeholder: f.placeholder || `Enter ${f.label || key}`,
      required: f.required !== false,
      secret: isSecret,
      help_text: f.help_text || '',
    };
  });

  return {
    id: capabilityId,
    capability_id: capabilityId,
    version: raw.version || '1.0.0',
    name: raw.name || 'MCP Template',
    description: raw.description || '',
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    category: spec.category || raw.category || 'General',
    icon: spec.icon || raw.icon || 'plug',
    documentation_url: spec.documentation_url || raw.documentation_url || null,
    trust_level: spec.trust_level || raw.trust_level || 'official_verified',
    maturity: spec.maturity || raw.maturity || 'stable',
    auth_mode: authMode,
    auth_type: authMode, // alias for legacy components
    is_oauth: authMode === 'oauth2',
    is_none_auth: authMode === 'none',
    endpoint: spec.endpoint_ref || raw.endpoint || null,
    default_endpoint: spec.endpoint_ref || raw.endpoint || null, // alias
    is_fixed_endpoint: Boolean(spec.endpoint_ref || raw.endpoint),
    setup_fields: setupFields,
    setup_instructions: Array.isArray(spec.setup_instructions)
      ? spec.setup_instructions
      : Array.isArray(raw.setup_instructions)
      ? raw.setup_instructions
      : [],
    raw,
  };
}

/**
 * Normalizes an MCP user connection record from GET /api/mcp/connections
 * or detail from GET /api/mcp/connections/{connection_id}/{version}
 *
 * Backend _safe_connection schema:
 * {
 *   connection_id: string (capability_id in MongoDB),
 *   version: string,
 *   name: string,
 *   description: string,
 *   status: 'draft' | 'review' | 'approved' | 'active',
 *   health: { status: string, checked_at: string, ... },
 *   spec: {
 *     endpoint_ref: string,
 *     transport: string,
 *     authentication: { mode: string },
 *     template_ref?: { capability_id: string, version: string },
 *     category?: string,
 *     icon?: string,
 *     allowed_tool_names?: string[]
 *   }
 * }
 */
export function normalizeMcpConnection(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const spec = raw.spec || {};
  const auth = spec.authentication || raw.authentication || {};
  const health = raw.health || raw.runtime_health || {};
  const connectionId = raw.connection_id || raw.capability_id || raw.id || '';

  const authMode = (
    auth.mode ||
    raw.auth_mode ||
    raw.authentication_mode ||
    'none'
  ).toLowerCase();

  const allowedToolNames = Array.isArray(spec.allowed_tool_names)
    ? spec.allowed_tool_names
    : Array.isArray(raw.selected_tool_names)
    ? raw.selected_tool_names
    : Array.isArray(raw.allowed_tool_names)
    ? raw.allowed_tool_names
    : [];

  return {
    id: connectionId,
    connection_id: connectionId,
    capability_id: connectionId, // alias so code accessing either never gets undefined
    version: raw.version || '1.0.0',
    name: raw.name || 'MCP Connection',
    description: raw.description || '',
    status: raw.status || 'connected',
    endpoint: spec.endpoint_ref || raw.endpoint || '',
    transport: spec.transport || raw.transport || 'streamable_http',
    auth_mode: authMode,
    is_oauth: authMode === 'oauth2',
    category: spec.category || raw.category || 'Custom',
    icon: spec.icon || raw.icon || 'blocks',
    template_ref: spec.template_ref || raw.template_ref || null,
    allowed_tool_names: allowedToolNames,
    selected_tool_names: allowedToolNames, // alias
    total_tools: allowedToolNames.length,
    health: {
      status: health.status || 'unknown',
      checked_at: health.checked_at || health.last_success_at || null,
      response_time_ms: health.response_time_ms || null,
      protocol_version: health.protocol_version || 'unknown',
      discovered_tool_count: health.discovered_tool_count || health.tool_count || 0,
    },
    last_validated_at: health.checked_at || health.last_success_at || raw.last_validated_at || null,
    raw,
  };
}

/**
 * Normalizes an MCP tool preview or candidate from validation/discovery
 */
export function normalizeMcpTool(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return {
      name: raw,
      tool_id: raw,
      description: '',
      risk_level: 'read_only',
      requires_approval: false,
      selected: false,
      builder_metadata: {},
      input_schema: { type: 'object' },
      output_schema: {},
      raw,
    };
  }

  const name = raw.name || raw.tool_id || raw.remote_tool_name || '';
  const toolId = raw.tool_id || raw.capability_id || name;
  const riskLevel = String(raw.risk_level || raw.suggested_risk_level || 'read_only').toLowerCase();
  const requiresApproval = Boolean(
    raw.requires_approval ??
    raw.builder_metadata?.requires_approval ??
    (riskLevel === 'write' || riskLevel === 'destructive')
  );

  return {
    name,
    tool_id: toolId,
    description: raw.description || raw.remote_description || '',
    risk_level: riskLevel,
    requires_approval: requiresApproval,
    selected: Boolean(raw.selected),
    builder_metadata: raw.builder_metadata || {},
    input_schema: raw.input_schema || { type: 'object' },
    output_schema: raw.output_schema || {},
    raw,
  };
}

/**
 * Compare two MAJOR.MINOR.PATCH strings. Non-numeric parts sort lowest.
 * Backend MCP connection versions are strict semver (see create_owned_mcp_successor).
 */
export function compareSemver(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Check if an MCP connection has a recent, healthy validation probe.
 * The backend enforces `require_recent_healthy_validation` with
 * `settings.MCP_VALIDATION_MAX_AGE_SECONDS` (default 900s / 15m).
 * A 60-second safety window is subtracted to prevent edge-of-expiry failures.
 *
 * @param {Object} connection
 * @param {number} [maxAgeSeconds=900]
 * @returns {boolean}
 */
export function isConnectionValidationFresh(connection, maxAgeSeconds = 900) {
  if (!connection) return false;
  const health = connection.health || connection.raw?.health || connection.raw?.runtime_health || {};
  const status = String(health.status || '').toLowerCase();
  if (status !== 'healthy' && status !== 'schema_changed') return false;

  const checkedAtStr = health.checked_at || health.last_success_at || connection.last_validated_at;
  if (!checkedAtStr) return false;

  const checkedAt = new Date(checkedAtStr).getTime();
  if (Number.isNaN(checkedAt)) return false;

  const ageSeconds = (Date.now() - checkedAt) / 1000;
  return ageSeconds >= 0 && ageSeconds < Math.max(0, maxAgeSeconds - 60);
}

/**
 * Updating tools creates a successor version of the same connection_id while the
 * previous active version stays in the catalog. Collapse the list so each
 * connection appears once, using the highest ACTIVE version (a leftover draft
 * successor from an interrupted update must not hide the working connection).
 * Falls back to the highest version when nothing is active yet.
 */
export function collapseConnectionVersions(connections) {
  const groups = new Map();
  (connections || []).forEach((conn) => {
    if (!conn?.connection_id) return;
    if (!groups.has(conn.connection_id)) groups.set(conn.connection_id, []);
    groups.get(conn.connection_id).push(conn);
  });

  const result = [];
  groups.forEach((versions) => {
    const sorted = [...versions].sort((x, y) => compareSemver(y.version, x.version));
    const active = sorted.find((v) => v.status === 'active');
    result.push(active || sorted[0]);
  });
  return result;
}

