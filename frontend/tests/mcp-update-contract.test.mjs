// Meridian AI MCP connection tool-update & validation contract tests
import assert from 'node:assert/strict';
import {
  compareSemver,
  collapseConnectionVersions,
  isConnectionValidationFresh,
} from '../src/services/mcp.normalize.js';

const store = new Map();
globalThis.localStorage = globalThis.localStorage || {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.sessionStorage = globalThis.sessionStorage || globalThis.localStorage;

const {
  apiUpdateMcpConnectionTools,
  apiSelectMcpTools,
} = await import('../src/services/mcp.api.js');

let passed = 0;
let total = 0;
async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ok ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL ${name}\n    ${err.message}`);
  }
}

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    const callRecord = { method, path, body: init.body ? JSON.parse(init.body) : null };
    calls.push(callRecord);
    const out = handler(callRecord);
    return new Response(JSON.stringify(out.body), {
      status: out.status || 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return calls;
}

console.log('\nRunning MCP Update & Validation Contract Tests...\n');

// ── Test 1: Semver ordering ──
await test('compareSemver orders semantic versions correctly', () => {
  assert.ok(compareSemver('1.0.10', '1.0.9') > 0);
  assert.ok(compareSemver('1.0.0', '1.0.1') < 0);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
});

// ── Test 2: Validation freshness checks ──
await test('isConnectionValidationFresh correctly identifies missing, stale, or healthy validation', () => {
  // Never validated
  assert.equal(isConnectionValidationFresh(null), false);
  assert.equal(isConnectionValidationFresh({}), false);
  assert.equal(isConnectionValidationFresh({ health: { status: 'unknown' } }), false);

  // Fresh healthy probe (< 900s, with 60s margin)
  const recentDate = new Date(Date.now() - 60 * 1000).toISOString();
  assert.equal(
    isConnectionValidationFresh({ health: { status: 'healthy', checked_at: recentDate } }),
    true
  );
  assert.equal(
    isConnectionValidationFresh({ health: { status: 'schema_changed', checked_at: recentDate } }),
    true
  );

  // Stale probe (> 840s)
  const staleDate = new Date(Date.now() - 860 * 1000).toISOString();
  assert.equal(
    isConnectionValidationFresh({ health: { status: 'healthy', checked_at: staleDate } }),
    false
  );

  // Unhealthy probe
  assert.equal(
    isConnectionValidationFresh({ health: { status: 'unhealthy', checked_at: recentDate } }),
    false
  );
});

// ── Test 3: Connection that has never been validated ──
await test('connection that has never been validated: validates source, creates successor, validates successor, then selects tools', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'unknown', checked_at: null },
  };

  const calls = mockFetch(({ path, method }) => {
    if (path === '/api/mcp/connections/mcp_1/1.0.0/validate' && method === 'POST') {
      return { body: { status: 'healthy', tool_count: 5 } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.0/versions' && method === 'POST') {
      return { body: { connection: { connection_id: 'mcp_1', version: '1.0.1', status: 'draft' } } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/validate' && method === 'POST') {
      return { body: { status: 'healthy', tool_count: 5 } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/tools' && method === 'POST') {
      return { body: { connection_id: 'mcp_1', version: '1.0.1', tools: [{ tool_id: 't1', version: '1.0.0' }] } };
    }
    return { status: 404, body: { detail: 'unexpected path: ' + path } };
  });

  const progress = [];
  const res = await apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], {
    connection,
    onProgress: (p) => progress.push(p.phase),
  });

  assert.equal(res.createdVersion, '1.0.1');
  assert.equal(calls.length, 4);
  assert.equal(calls[0].path, '/api/mcp/connections/mcp_1/1.0.0/validate');
  assert.equal(calls[1].path, '/api/mcp/connections/mcp_1/1.0.0/versions');
  assert.equal(calls[2].path, '/api/mcp/connections/mcp_1/1.0.1/validate');
  assert.equal(calls[3].path, '/api/mcp/connections/mcp_1/1.0.1/tools');
  assert.deepEqual(progress, ['validating_source', 'creating_version', 'validating_target', 'updating_tools']);
});

// ── Test 4: Already validated source connection ──
await test('connection with fresh validation: skips source validation, creates successor, validates successor, then selects tools', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'healthy', checked_at: new Date(Date.now() - 30 * 1000).toISOString() },
  };

  const calls = mockFetch(({ path, method }) => {
    if (path === '/api/mcp/connections/mcp_1/1.0.0/versions' && method === 'POST') {
      return { body: { connection: { connection_id: 'mcp_1', version: '1.0.1', status: 'draft' } } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/validate' && method === 'POST') {
      return { body: { status: 'healthy', tool_count: 5 } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/tools' && method === 'POST') {
      return { body: { connection_id: 'mcp_1', version: '1.0.1', tools: [{ tool_id: 't1', version: '1.0.0' }] } };
    }
    return { status: 404, body: { detail: 'unexpected path: ' + path } };
  });

  const res = await apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], {
    connection,
  });

  assert.equal(res.createdVersion, '1.0.1');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].path, '/api/mcp/connections/mcp_1/1.0.0/versions');
  assert.equal(calls[1].path, '/api/mcp/connections/mcp_1/1.0.1/validate');
  assert.equal(calls[2].path, '/api/mcp/connections/mcp_1/1.0.1/tools');
});

// ── Test 5: Source validation failure stops before version creation ──
await test('source validation failure halts execution without creating any successor draft', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'unknown' },
  };

  const calls = mockFetch(({ path }) => {
    if (path.endsWith('/validate')) {
      return { status: 409, body: { detail: 'MCP server endpoint unreachable or invalid credential' } };
    }
    return { status: 200, body: {} };
  });

  await assert.rejects(
    () => apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], { connection }),
    (err) => err.phase === 'validation' && /unreachable or invalid credential/.test(err.message)
  );

  // Must only have called the validate endpoint once; never called /versions or /tools
  assert.equal(calls.length, 1);
  assert.ok(calls[0].path.endsWith('/validate'));
  assert.ok(!calls.some((c) => c.path.endsWith('/versions')));
});

// ── Test 6: Stale validation triggers re-validation before version creation ──
await test('stale validation triggers re-validation before version creation', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'healthy', checked_at: new Date(Date.now() - 1000 * 1000).toISOString() }, // ~16m old
  };

  const calls = mockFetch(({ path }) => {
    if (path === '/api/mcp/connections/mcp_1/1.0.0/validate') {
      return { body: { status: 'healthy' } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.0/versions') {
      return { body: { connection: { connection_id: 'mcp_1', version: '1.0.1', status: 'draft' } } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/validate') {
      return { body: { status: 'healthy' } };
    }
    if (path === '/api/mcp/connections/mcp_1/1.0.1/tools') {
      return { body: { connection_id: 'mcp_1', version: '1.0.1', tools: [] } };
    }
    return { status: 404, body: { detail: 'not found' } };
  });

  await apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], { connection });
  assert.equal(calls[0].path, '/api/mcp/connections/mcp_1/1.0.0/validate');
});

// ── Test 7: Version creation failure surfaces proper error ──
await test('version creation failure surfaces version_creation error phase', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'healthy', checked_at: new Date().toISOString() },
  };

  mockFetch(({ path }) => {
    if (path.endsWith('/versions')) {
      return { status: 409, body: { detail: 'Only an active MCP connection can create a successor version' } };
    }
    return { status: 200, body: {} };
  });

  await assert.rejects(
    () => apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], { connection }),
    (err) => err.phase === 'version_creation' && /Only an active MCP connection/.test(err.message)
  );
});

// ── Test 8: Failure after draft creation attaches draftVersion for safe retry ──
await test('tool selection failure after draft creation attaches draftVersion for retry', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'healthy', checked_at: new Date().toISOString() },
  };

  mockFetch(({ path }) => {
    if (path.endsWith('/versions')) {
      return { body: { connection: { connection_id: 'mcp_1', version: '1.0.1', status: 'draft' } } };
    }
    if (path.endsWith('/1.0.1/validate')) {
      return { body: { status: 'healthy' } };
    }
    if (path.endsWith('/1.0.1/tools')) {
      return { status: 409, body: { detail: 'Selected MCP tools are not present in the latest discovery' } };
    }
    return { status: 404, body: {} };
  });

  await assert.rejects(
    () => apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], { connection }),
    (err) => err.draftVersion === '1.0.1' && err.phase === 'tool_selection'
  );
});

// ── Test 9: Retry reuses existing draft without creating duplicate versions ──
await test('retry reuses existing draft version without calling /versions again', async () => {
  const connection = {
    connection_id: 'mcp_1',
    version: '1.0.0',
    status: 'active',
    health: { status: 'healthy', checked_at: new Date().toISOString() },
  };

  const calls = mockFetch(({ path }) => {
    if (path.endsWith('/1.0.1/validate')) {
      return { body: { status: 'healthy' } };
    }
    if (path.endsWith('/1.0.1/tools')) {
      return { body: { connection_id: 'mcp_1', version: '1.0.1', tools: [{ tool_id: 't1', version: '1.0.0' }] } };
    }
    return { status: 404, body: { detail: 'unexpected path: ' + path } };
  });

  const res = await apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', ['tool_a'], {
    connection,
    draftVersion: '1.0.1',
  });

  assert.equal(res.createdVersion, '1.0.1');
  assert.ok(!calls.some((c) => c.path.endsWith('/versions')));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].path, '/api/mcp/connections/mcp_1/1.0.1/validate');
  assert.equal(calls[1].path, '/api/mcp/connections/mcp_1/1.0.1/tools');
});

// ── Test 10: Empty selection rejected client-side before any API calls ──
await test('empty selection is rejected before any network request', async () => {
  const calls = mockFetch(() => ({ body: {} }));
  await assert.rejects(() => apiUpdateMcpConnectionTools('mcp_1', '1.0.0', 'active', []));
  assert.equal(calls.length, 0);
});

// ── Test 11: Ordinary tool selection API works independently ──
await test('ordinary apiSelectMcpTools works directly for new connections', async () => {
  const calls = mockFetch(({ path, body }) => {
    if (path === '/api/mcp/connections/mcp_new/1.0.0/tools') {
      return { body: { connection_id: 'mcp_new', version: '1.0.0', tools: body.selected_tool_names } };
    }
    return { status: 404, body: {} };
  });

  const res = await apiSelectMcpTools('mcp_new', '1.0.0', ['t1', 't2']);
  assert.equal(res.connection_id, 'mcp_new');
  assert.equal(calls.length, 1);
});

// ── Test 12: collapseConnectionVersions keeps highest active version per connection and does not merge distinct connections ──
await test('collapseConnectionVersions keeps highest active version and preserves distinct connections with same name/endpoint', () => {
  const out = collapseConnectionVersions([
    { connection_id: 'conn_1', version: '1.0.0', status: 'active', name: 'My Server', endpoint: 'https://mcp.example.com' },
    { connection_id: 'conn_1', version: '1.0.1', status: 'active', name: 'My Server', endpoint: 'https://mcp.example.com' },
    { connection_id: 'conn_1', version: '1.0.2', status: 'draft', name: 'My Server', endpoint: 'https://mcp.example.com' },
    { connection_id: 'conn_2', version: '1.0.0', status: 'active', name: 'My Server', endpoint: 'https://mcp.example.com' }, // same name & endpoint but distinct connection_id!
  ]);

  assert.equal(out.length, 2);
  const conn1 = out.find((c) => c.connection_id === 'conn_1');
  const conn2 = out.find((c) => c.connection_id === 'conn_2');
  assert.ok(conn1);
  assert.ok(conn2);
  // Picks 1.0.1 active (not 1.0.0 active, and not 1.0.2 draft)
  assert.equal(conn1.version, '1.0.1');
  assert.equal(conn2.version, '1.0.0');
});

console.log(`\nMCP Update Contract Tests passed: ${passed}/${total}\n`);
if (passed !== total) process.exit(1);
