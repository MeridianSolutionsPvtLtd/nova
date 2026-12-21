// ─── Agent DNA Configuration Contract & Payload Tests ──────────
import assert from 'node:assert/strict';
import {
  ALLOWED_AGENT_CONFIG_FIELDS,
  buildAgentConfigPayload,
  apiGetAgentConfig,
  apiUpdateAgentConfig,
} from '../src/services/agents.api.js';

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

console.log('\nRunning Agent DNA Configuration Contract Tests...\n');

// ─── 1. ALLOWED_AGENT_CONFIG_FIELDS list matches backend ──────
test('ALLOWED_AGENT_CONFIG_FIELDS matches backend allowed set exactly', () => {
  const expectedBackendFields = new Set([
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
  ]);
  assert.equal(ALLOWED_AGENT_CONFIG_FIELDS.length, expectedBackendFields.size);
  ALLOWED_AGENT_CONFIG_FIELDS.forEach(f => {
    assert.ok(expectedBackendFields.has(f), `Unexpected field: ${f}`);
  });
});

// ─── 2. Filter unallowed/read-only fields ───────────────────────
test('buildAgentConfigPayload strips status, supports_files, tool_metadata, agent_id', () => {
  const fullConfigFromServer = {
    agent_id: '6abe14f8f87f888020261bd7',
    _id: '6abe14f8f87f888020261bd7',
    name: 'My Assistant',
    status: 'active',
    supports_files: true,
    tool_metadata: [{ tool_id: 'web_search', version: '1.0.0' }],
    tools: ['web_search'],
    system_prompt: 'You are an assistant',
    created_at: '2026-10-13T10:00:00Z',
    updated_at: '2026-10-13T10:00:00Z',
  };

  const payload = buildAgentConfigPayload(fullConfigFromServer);

  assert.equal(payload.name, 'My Assistant');
  assert.equal(payload.system_prompt, 'You are an assistant');
  assert.deepEqual(payload.tools, ['web_search']);
  assert.equal(payload.status, undefined);
  assert.equal(payload.supports_files, undefined);
  assert.equal(payload.tool_metadata, undefined);
  assert.equal(payload.agent_id, undefined);
  assert.equal(payload._id, undefined);
  assert.equal(payload.created_at, undefined);
  assert.equal(payload.updated_at, undefined);
});

// ─── 3. Unwraps { config: { ... } } wrapper ───────────────────
test('buildAgentConfigPayload unwraps nested { config: { ... } } responses', () => {
  const wrapped = {
    agent_id: '123',
    config: {
      name: 'Unwrapped Agent',
      system_prompt: 'Prompt',
      tools: ['web_search'],
    },
  };

  const payload = buildAgentConfigPayload(wrapped);
  assert.equal(payload.name, 'Unwrapped Agent');
  assert.equal(payload.system_prompt, 'Prompt');
  assert.deepEqual(payload.tools, ['web_search']);
});

// ─── 4. Synchronizes tools and tool_refs ───────────────────────
test('buildAgentConfigPayload synchronizes tool_refs with tools', () => {
  const config = {
    name: 'Agent',
    tools: ['web_search', 'extract_data_from_file', 'notion_search'],
    tool_refs: [
      { tool_id: 'web_search', version: '2.1.0' }, // preserves custom version
      { tool_id: 'old_removed_tool', version: '1.0.0' }, // drops removed tool ref
    ],
  };

  const payload = buildAgentConfigPayload(config);
  assert.equal(payload.tool_refs.length, 3);
  assert.deepEqual(payload.tool_refs, [
    { tool_id: 'web_search', version: '2.1.0' },
    { tool_id: 'extract_data_from_file', version: '1.0.0' },
    { tool_id: 'notion_search', version: '1.0.0' },
  ]);
});

// ─── 5. Cleans up crew_roles when tools are removed ───────────
test('buildAgentConfigPayload removes unassigned tools from crew_roles', () => {
  const config = {
    name: 'Crew Agent',
    tools: ['web_search'],
    crew_roles: [
      {
        role: 'Researcher',
        assigned_tools: ['web_search', 'removed_tool'],
      },
      {
        role: 'Writer',
        assigned_tools: ['removed_tool'],
      },
    ],
  };

  const payload = buildAgentConfigPayload(config);
  assert.deepEqual(payload.crew_roles[0].assigned_tools, ['web_search']);
  assert.deepEqual(payload.crew_roles[1].assigned_tools, []);
});

// ─── 6. Cleans up tool_governance when tools are removed ──────
test('buildAgentConfigPayload cleans up tool_governance for removed tools', () => {
  const config = {
    name: 'Gov Agent',
    tools: ['web_search'],
    tool_governance: {
      web_search: { max_calls: 5 },
      removed_tool: { max_calls: 10 },
    },
  };

  const payload = buildAgentConfigPayload(config);
  assert.deepEqual(payload.tool_governance, {
    web_search: { max_calls: 5 },
  });
});

// ─── 7. MCP canonical capability_id handling ──────────────────
test('buildAgentConfigPayload supports MCP tool capability_ids', () => {
  const mcpId = 'mcp-b52a18a521044fd684f4fd3c5b29afde.notion_search_0420310c90';
  const config = {
    name: 'Notion Agent',
    tools: ['web_search', mcpId],
    tool_refs: [{ tool_id: mcpId, version: '1.0.0' }],
    crew_roles: [
      {
        role: 'Notion Specialist',
        assigned_tools: [mcpId],
      },
    ],
  };

  const payload = buildAgentConfigPayload(config);
  assert.deepEqual(payload.tools, ['web_search', mcpId]);
  assert.equal(payload.tool_refs.find(r => r.tool_id === mcpId)?.version, '1.0.0');
  assert.deepEqual(payload.crew_roles[0].assigned_tools, [mcpId]);
});

// ─── 8. Identifier validation guards ──────────────────────────
await testAsync('apiGetAgentConfig throws on empty agentId', async () => {
  await assert.rejects(
    () => apiGetAgentConfig(''),
    { message: /Invalid agentId/ }
  );
  await assert.rejects(
    () => apiGetAgentConfig(null),
    { message: /Invalid agentId/ }
  );
});

await testAsync('apiUpdateAgentConfig throws on empty agentId', async () => {
  await assert.rejects(
    () => apiUpdateAgentConfig('', { name: 'Test' }),
    { message: /Invalid agentId/ }
  );
});

console.log(`\nAgent DNA Contract Tests passed: ${passed}/${total}\n`);
