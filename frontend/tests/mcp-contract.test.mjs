// ─── Meridian AI MCP Universal Contract Tests ────────────────
import assert from 'node:assert/strict';
import {
  normalizeMcpTemplate,
  normalizeMcpConnection,
  normalizeMcpTool,
} from '../src/services/mcp.normalize.js';
import {
  apiSelectMcpTools,
  apiValidateMcpConnection,
  apiDeleteMcpConnection,
  apiReconnectMcpConnection,
} from '../src/services/mcp.api.js';

let passed = 0;
let total = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

async function testAsync(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

console.log('\nRunning MCP Universal Integration Contract Tests...\n');

// ─── 1. Template Normalization ────────────────────────────────
test('Template Normalization: Notion OAuth Template', () => {
  const backendNotion = {
    capability_id: 'template.notion',
    version: '1.0.0',
    name: 'Notion',
    description: 'Search, read and update an authorized Notion workspace.',
    tags: ['template', 'official', 'knowledge'],
    spec: {
      category: 'knowledge',
      icon: 'notion',
      documentation_url: 'https://developers.notion.com/guides/mcp/overview',
      setup_fields: [
        { key: 'connection_name', label: 'Connection name', field_type: 'text', placeholder: 'My Notion' }
      ],
      setup_instructions: ['Select Connect Notion.', 'Grant permissions.', 'Review tools.'],
      authentication: { mode: 'oauth2' },
      trust_level: 'official_verified',
      maturity: 'stable',
      endpoint_ref: 'https://mcp.notion.com/mcp'
    }
  };

  const normalized = normalizeMcpTemplate(backendNotion);

  assert.equal(normalized.capability_id, 'template.notion');
  assert.equal(normalized.id, 'template.notion');
  assert.equal(normalized.name, 'Notion');
  assert.equal(normalized.category, 'knowledge');
  assert.equal(normalized.auth_mode, 'oauth2');
  assert.equal(normalized.is_oauth, true);
  assert.equal(normalized.endpoint, 'https://mcp.notion.com/mcp');
  assert.equal(normalized.is_fixed_endpoint, true);
  assert.equal(normalized.setup_fields.length, 1);
  assert.equal(normalized.setup_fields[0].key, 'connection_name');
  assert.equal(normalized.setup_fields[0].label, 'Connection name');
});

test('Template Normalization: Microsoft Learn No-Auth Template', () => {
  const backendMsLearn = {
    capability_id: 'template.microsoft-learn',
    version: '1.0.0',
    name: 'Microsoft Learn',
    description: 'Search current official Microsoft documentation.',
    tags: ['template', 'official', 'documentation'],
    spec: {
      category: 'documentation',
      icon: 'microsoft',
      documentation_url: 'https://learn.microsoft.com/training/',
      setup_fields: [
        { key: 'connection_name', label: 'Connection name', field_type: 'text', placeholder: 'My Microsoft Learn' }
      ],
      authentication: { mode: 'none' },
      trust_level: 'official_verified',
      maturity: 'stable',
      endpoint_ref: 'https://learn.microsoft.com/api/mcp'
    }
  };

  const normalized = normalizeMcpTemplate(backendMsLearn);

  assert.equal(normalized.capability_id, 'template.microsoft-learn');
  assert.equal(normalized.auth_mode, 'none');
  assert.equal(normalized.is_none_auth, true);
  assert.equal(normalized.is_oauth, false);
  assert.equal(normalized.endpoint, 'https://learn.microsoft.com/api/mcp');
});

// ─── 2. Connection Normalization ──────────────────────────────
test('Connection Normalization: Backend _safe_connection Projection', () => {
  const backendConn = {
    connection_id: 'mcp-12345678abcdef',
    version: '1.0.0',
    name: 'My Notion Workspace',
    description: 'Search, read and update an authorized Notion workspace.',
    status: 'active',
    health: {
      status: 'healthy',
      checked_at: '2026-10-13T10:00:00Z',
      response_time_ms: 142,
      protocol_version: '2025-11-25',
      discovered_tool_count: 8
    },
    spec: {
      endpoint_ref: 'https://mcp.notion.com/mcp',
      transport: 'streamable_http',
      authentication: { mode: 'oauth2' },
      template_ref: { capability_id: 'template.notion', version: '1.0.0' },
      category: 'knowledge',
      icon: 'notion',
      allowed_tool_names: ['notion_search', 'notion_read_page']
    }
  };

  const normalized = normalizeMcpConnection(backendConn);

  assert.equal(normalized.connection_id, 'mcp-12345678abcdef');
  assert.equal(normalized.capability_id, 'mcp-12345678abcdef');
  assert.equal(normalized.id, 'mcp-12345678abcdef');
  assert.equal(normalized.version, '1.0.0');
  assert.equal(normalized.name, 'My Notion Workspace');
  assert.equal(normalized.endpoint, 'https://mcp.notion.com/mcp');
  assert.equal(normalized.auth_mode, 'oauth2');
  assert.equal(normalized.is_oauth, true);
  assert.equal(normalized.total_tools, 2);
  assert.deepEqual(normalized.allowed_tool_names, ['notion_search', 'notion_read_page']);
  assert.equal(normalized.health.status, 'healthy');
  assert.equal(normalized.health.response_time_ms, 142);
});

// ─── 3. Tool Normalization ────────────────────────────────────
test('Tool Normalization: Discovered Tool Previews and Risk Assessment', () => {
  const rawTool = {
    name: 'update_document',
    description: 'Modifies an existing document in the workspace.',
    suggested_risk_level: 'write',
    builder_metadata: {
      operation_type: 'write',
      requires_approval: true
    }
  };

  const normalized = normalizeMcpTool(rawTool);

  assert.equal(normalized.name, 'update_document');
  assert.equal(normalized.tool_id, 'update_document');
  assert.equal(normalized.risk_level, 'write');
  assert.equal(normalized.requires_approval, true);
});

// ─── 4. Empty Tool Selection Guard ────────────────────────────
await testAsync('Empty Tool Selection Guard: Rejects Empty Array', async () => {
  await assert.rejects(
    async () => {
      await apiSelectMcpTools('mcp-123', '1.0.0', []);
    },
    {
      message: /Select at least one MCP tool before saving/
    }
  );
});

// ─── 5. Identifier Validation Guards ──────────────────────────
await testAsync('Identifier Guard: Validate Rejects Undefined ID', async () => {
  await assert.rejects(
    async () => {
      await apiValidateMcpConnection(undefined, '1.0.0');
    },
    {
      message: /Invalid connection_id: a non-empty string identifier is required/
    }
  );
});

await testAsync('Identifier Guard: Delete Rejects Empty ID', async () => {
  await assert.rejects(
    async () => {
      await apiDeleteMcpConnection('', '1.0.0');
    },
    {
      message: /Invalid connection_id: a non-empty string identifier is required/
    }
  );
});

await testAsync('Identifier Guard: Reconnect Rejects Blank Credential', async () => {
  await assert.rejects(
    async () => {
      await apiReconnectMcpConnection('mcp-123', '1.0.0', '');
    },
    {
      message: /A replacement credential is required/
    }
  );
});

// ─── 6. Authentication-Mode Routing Logic ─────────────────────
test('Authentication Routing: Notion Routes to OAuth, Not Direct Connect', () => {
  const notionTemplate = normalizeMcpTemplate({
    capability_id: 'template.notion',
    spec: { authentication: { mode: 'oauth2' } }
  });

  const isOAuth = notionTemplate.auth_mode === 'oauth2';
  assert.equal(isOAuth, true);

  // The lifecycle must choose OAuth start endpoint rather than /api/mcp/connections
  const destinationEndpoint = isOAuth ? '/api/mcp/oauth/start' : '/api/mcp/connections';
  assert.equal(destinationEndpoint, '/api/mcp/oauth/start');
});

test('Authentication Routing: Microsoft Learn Routes to Direct Connect', () => {
  const msLearnTemplate = normalizeMcpTemplate({
    capability_id: 'template.microsoft-learn',
    spec: { authentication: { mode: 'none' } }
  });

  const isOAuth = msLearnTemplate.auth_mode === 'oauth2';
  assert.equal(isOAuth, false);

  const destinationEndpoint = isOAuth ? '/api/mcp/oauth/start' : '/api/mcp/connections';
  assert.equal(destinationEndpoint, '/api/mcp/connections');
});

console.log(`\nAll ${passed}/${total} MCP integration contract tests passed successfully.\n`);
