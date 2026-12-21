import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The guided Microsoft setup panel is shown after any MCP connection is saved.
// Servers without the optional microsoft-setup endpoint must hide it quietly,
// not show "Microsoft setup failed (404)".

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { apiMicrosoftMcpSetup } = await import('../src/services/mcp.api.js');

function respond(status, body) {
  globalThis.fetch = async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('metadata 404 means Microsoft setup is not supported', async () => {
  respond(404, { detail: 'Not Found' });
  assert.deepEqual(await apiMicrosoftMcpSetup('conn_1', 'v1'), { supported: false });
});

test('metadata from a supporting server is passed through', async () => {
  respond(200, { supported: true, enabled: true, can_authorize: true });
  assert.deepEqual(await apiMicrosoftMcpSetup('conn_1', 'v1'), { supported: true, enabled: true, can_authorize: true });
});

test('other metadata failures still surface as errors', async () => {
  respond(500, { detail: 'boom' });
  await assert.rejects(apiMicrosoftMcpSetup('conn_1', 'v1'), /boom/);
});

test('start/status 404 still surfaces as an error', async () => {
  respond(404, { detail: 'Not Found' });
  await assert.rejects(apiMicrosoftMcpSetup('conn_1', 'v1', 'start', { resource: 'graph' }));
});

test('panel renders nothing when setup is unsupported', () => {
  const src = fs.readFileSync(new URL('../src/components/mcp/MicrosoftSetupPanel.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes("if (!metadata?.supported && !error) return null"));
});
