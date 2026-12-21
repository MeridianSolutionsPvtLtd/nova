// ─── Phase 2B.4: Live Publishing & Public Widget Contract Tests ──────
import assert from 'node:assert/strict';
import {
  apiGetAgentPublication,
  apiCreateAgentPublication,
  apiUpdateAgentPublication,
  apiRotatePublicationToken,
  apiRevokeAgentPublication,
  apiGetPublicProfile,
  apiCreateVisitorSession,
  apiExecutePublicRun,
  apiGetPublicThreadHistory,
  classifyPublicError,
  generateEmbedSnippets,
  normalizePublishSettings,
  saveDraftPublishSettings,
  getStoredPublishSettings,
  DEFAULT_PUBLISH_SETTINGS,
} from '../src/services/publishing.service.js';

let passed = 0;
let total = 0;

function test(name, fn) {
  total++;
  return Promise.resolve()
    .then(() => fn())
    .then(() => {
      console.log(`  ✓ ${name}`);
      passed++;
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    });
}

console.log('\nRunning Phase 2B.4 Live Website Publishing & Widget Contract Tests...\n');

// Mock localStorage if in node environment
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

// ─── 1. Owner Publication Management API Contracts ───────────────────────────

await test('apiGetAgentPublication returns null on 404 (unpublished agent)', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    assert.ok(url.includes('/api/agents/agent-unpub-1/publication'));
    assert.equal(opts.method, 'GET');
    return {
      status: 404,
      ok: false,
      json: async () => ({ detail: 'Publication not found' }),
    };
  };

  try {
    const res = await apiGetAgentPublication('agent-unpub-1');
    assert.equal(res, null, 'Expected 404 to return null');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiCreateAgentPublication formats payload and returns one-time token', async () => {
  const origFetch = globalThis.fetch;
  let sentPayload = null;

  globalThis.fetch = async (url, opts) => {
    assert.ok(url.includes('/api/agents/agent-101/publication'));
    assert.equal(opts.method, 'POST');
    sentPayload = JSON.parse(opts.body);
    return {
      status: 201,
      ok: true,
      json: async () => ({
        publication_id: 'pub_test_123',
        agent_id: 'agent-101',
        status: 'active',
        publish_token: 'pub_live_secret_onetime_abc123',
        token_masked: 'pub_live_****abc123',
        widget_mode: sentPayload.widget_mode,
        primary_color: sentPayload.primary_color,
      }),
    };
  };

  try {
    const res = await apiCreateAgentPublication('agent-101', {
      widgetMode: 'floating',
      primaryColor: '#7C3AED',
      agentTitle: 'Sales Representative',
      allowedOrigins: ['https://shop.example.com'],
    });

    assert.equal(sentPayload.widget_mode, 'floating');
    assert.equal(sentPayload.primary_color, '#7C3AED');
    assert.deepEqual(sentPayload.allowed_origins, ['https://shop.example.com']);
    assert.deepEqual(sentPayload.allowed_tools, []); // Must be empty
    assert.equal(res.status, 'active');
    assert.equal(res.publish_token, 'pub_live_secret_onetime_abc123');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiUpdateAgentPublication sends PATCH and updates publication status', async () => {
  const origFetch = globalThis.fetch;
  let sentMethod = null;
  let sentBody = null;

  globalThis.fetch = async (url, opts) => {
    assert.ok(url.includes('/api/agents/agent-101/publication'));
    sentMethod = opts.method;
    sentBody = JSON.parse(opts.body);
    return {
      status: 200,
      ok: true,
      json: async () => ({
        publication_id: 'pub_test_123',
        status: sentBody.status,
      }),
    };
  };

  try {
    const res = await apiUpdateAgentPublication('agent-101', { status: 'disabled' });
    assert.equal(sentMethod, 'PATCH');
    assert.equal(sentBody.status, 'disabled');
    assert.equal(res.status, 'disabled');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiRotatePublicationToken requests rotation and returns new one-time token', async () => {
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (url, opts) => {
    assert.ok(url.includes('/api/agents/agent-101/publication/rotate-token'));
    assert.equal(opts.method, 'POST');
    return {
      status: 200,
      ok: true,
      json: async () => ({
        publication_id: 'pub_test_123',
        new_publish_token: 'pub_live_rotated_xyz789',
        token_masked: 'pub_live_****xyz789',
        status: 'active',
        rotated_at: new Date().toISOString(),
      }),
    };
  };

  try {
    const res = await apiRotatePublicationToken('agent-101');
    assert.equal(res.new_publish_token, 'pub_live_rotated_xyz789');
    assert.equal(res.token_masked, 'pub_live_****xyz789');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiRevokeAgentPublication sends DELETE and marks publication revoked', async () => {
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (url, opts) => {
    assert.ok(url.includes('/api/agents/agent-101/publication'));
    assert.equal(opts.method, 'DELETE');
    return {
      status: 200,
      ok: true,
      json: async () => ({
        publication_id: 'pub_test_123',
        status: 'revoked',
        revoked_at: new Date().toISOString(),
      }),
    };
  };

  try {
    const res = await apiRevokeAgentPublication('agent-101');
    assert.equal(res.status, 'revoked');
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ─── 2. Public Visitor API Transport Contracts (Zero URL Token Leakage) ──────

await test('apiGetPublicProfile uses X-Publication-Token header and clean /profile URL', async () => {
  const origFetch = globalThis.fetch;
  let requestedUrl = null;
  let sentHeaders = null;

  globalThis.fetch = async (url, opts) => {
    requestedUrl = url;
    sentHeaders = opts.headers;
    return {
      status: 200,
      ok: true,
      json: async () => ({
        publication_id: 'pub_123',
        agent_title: 'Support Bot',
        primary_color: '#0066FF',
      }),
    };
  };

  try {
    const res = await apiGetPublicProfile('pub_live_test_token_999');
    assert.ok(requestedUrl.endsWith('/api/public/agents/profile'));
    assert.ok(!requestedUrl.includes('pub_live_test_token_999'), 'Token must NEVER be in URL');
    assert.equal(sentHeaders['X-Publication-Token'], 'pub_live_test_token_999');
    assert.equal(res.agent_title, 'Support Bot');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiCreateVisitorSession uses X-Publication-Token header and clean /sessions URL', async () => {
  const origFetch = globalThis.fetch;
  let requestedUrl = null;
  let sentHeaders = null;

  globalThis.fetch = async (url, opts) => {
    requestedUrl = url;
    sentHeaders = opts.headers;
    return {
      status: 201,
      ok: true,
      json: async () => ({
        session_token: 'vsess_eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy',
        thread_id: 'pub_th_sess123',
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      }),
    };
  };

  try {
    const res = await apiCreateVisitorSession('pub_live_test_token_999', 'https://host.com');
    assert.ok(requestedUrl.endsWith('/api/public/agents/sessions'));
    assert.ok(!requestedUrl.includes('pub_live_test_token_999'), 'Token must NEVER be in URL');
    assert.equal(sentHeaders['X-Publication-Token'], 'pub_live_test_token_999');
    assert.ok(res.session_token.startsWith('vsess_'));
    assert.ok(res.thread_id.startsWith('pub_th_'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiExecutePublicRun uses Authorization: Bearer and clean /run URL', async () => {
  const origFetch = globalThis.fetch;
  let requestedUrl = null;
  let sentHeaders = null;
  let sentBody = null;

  globalThis.fetch = async (url, opts) => {
    requestedUrl = url;
    sentHeaders = opts.headers;
    sentBody = JSON.parse(opts.body);
    return {
      status: 200,
      ok: true,
      json: async () => ({
        status: 'success',
        response: 'Hello from isolated agent',
        thread_id: 'pub_th_sess123',
        turn_id: 'turn_abc',
      }),
    };
  };

  try {
    const res = await apiExecutePublicRun('vsess_jwt_sample_token', 'What is your refund policy?', 'pub_th_sess123');
    assert.ok(requestedUrl.endsWith('/api/public/agents/run'));
    assert.ok(!requestedUrl.includes('vsess_'), 'Bearer token must NEVER be in URL');
    assert.equal(sentHeaders['Authorization'], 'Bearer vsess_jwt_sample_token');
    assert.equal(sentBody.message, 'What is your refund policy?');
    assert.equal(sentBody.thread_id, 'pub_th_sess123');
    assert.equal(res.status, 'success');
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test('apiGetPublicThreadHistory uses Authorization header and thread ID', async () => {
  const origFetch = globalThis.fetch;
  let requestedUrl = null;
  let sentHeaders = null;

  globalThis.fetch = async (url, opts) => {
    requestedUrl = url;
    sentHeaders = opts.headers;
    return {
      status: 200,
      ok: true,
      json: async () => ({
        thread_id: 'pub_th_123',
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    };
  };

  try {
    const res = await apiGetPublicThreadHistory('vsess_jwt_sample_token', 'pub_th_123');
    assert.ok(requestedUrl.endsWith('/api/public/agents/threads/pub_th_123/messages'));
    assert.equal(sentHeaders['Authorization'], 'Bearer vsess_jwt_sample_token');
    assert.equal(res.messages.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ─── 3. Error Classification ────────────────────────────────────────────────

test('classifyPublicError provides actionable error messages for all HTTP status codes', () => {
  assert.ok(classifyPublicError(401).includes('expired'));
  assert.ok(classifyPublicError(403).includes('origin is not authorized'));
  assert.ok(classifyPublicError(410).includes('revoked'));
  assert.ok(classifyPublicError(423).includes('temporarily disabled'));
  assert.ok(classifyPublicError(429).includes('limit reached'));
  assert.ok(classifyPublicError(500).includes('temporarily unavailable'));
});

// ─── 4. Embed Snippet Generation & Credential Leakage Guards ────────────────

test('generateEmbedSnippets creates clean production script and iframe embeds', () => {
  const { standaloneUrl, scriptSnippet, iframeSnippet } = generateEmbedSnippets({
    publishToken: 'pub_live_token_777',
    settings: {
      widgetMode: 'floating',
      primaryColor: '#0066FF',
      widgetPosition: 'bottom-right',
    },
    baseUrl: 'https://nova.meridian.com',
  });

  // Verify standaloneUrl is clean
  assert.equal(standaloneUrl, 'https://nova.meridian.com/embed');
  assert.ok(!standaloneUrl.includes('pub_live_'), 'URL must NOT include publication token');

  // Verify script tag
  assert.ok(scriptSnippet.includes('<script'));
  assert.ok(scriptSnippet.includes('src="https://nova.meridian.com/widget.js"'));
  assert.ok(scriptSnippet.includes('data-agent-token="pub_live_token_777"'));

  // Verify iframe embed
  assert.ok(iframeSnippet.includes('<iframe'));
  assert.ok(iframeSnippet.includes('src="https://nova.meridian.com/embed"'));
  assert.ok(!iframeSnippet.includes('pub_live_token_777'), 'Iframe URL must NOT include token');

  // Verify zero owner credentials leaked
  const allSnippets = `${scriptSnippet} ${iframeSnippet}`;
  assert.ok(!allSnippets.includes('Authorization'));
  assert.ok(!allSnippets.includes('Bearer'));
  assert.ok(!allSnippets.includes('meridian_access_token'));
});

// ─── 5. Per-Agent Settings & Storage Isolation ──────────────────────────────

test('saveDraftPublishSettings isolates settings per agent without storing raw tokens', () => {
  const agentA = 'agent_alpha_1';
  const agentB = 'agent_beta_2';

  saveDraftPublishSettings(agentA, { primaryColor: '#0066FF', agentTitle: 'Agent Alpha' });
  saveDraftPublishSettings(agentB, { primaryColor: '#E11D48', agentTitle: 'Agent Beta' });

  const loadedA = getStoredPublishSettings(agentA);
  const loadedB = getStoredPublishSettings(agentB);

  assert.equal(loadedA.agentTitle, 'Agent Alpha');
  assert.equal(loadedA.primaryColor, '#0066FF');
  assert.equal(loadedB.agentTitle, 'Agent Beta');
  assert.equal(loadedB.primaryColor, '#E11D48');

  // Ensure raw publication tokens are never written to storage
  const storageKeys = Object.keys(globalThis.localStorage);
  for (const k of storageKeys) {
    const val = globalThis.localStorage.getItem(k);
    if (typeof val === 'string') {
      assert.ok(!val.includes('pub_live_'), 'Raw publication token must NEVER be persisted to localStorage');
    }
  }
});

console.log(`\nAll ${passed}/${total} Live Publishing & Public Widget contract tests passed successfully.\n`);
