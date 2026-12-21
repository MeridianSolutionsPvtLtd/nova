import { test } from 'node:test';
import assert from 'node:assert/strict';

// The backend live-trace socket (/api/ws/trace/{id}) requires the JWT access
// token as a `token` query parameter; browsers cannot set WebSocket headers.

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { getTraceWebSocketUrl } = await import('../src/services/http.js');
const { STORAGE_KEYS } = await import('../src/config/env.js');

test('trace socket URL carries the access token', () => {
  localStorage.setItem(STORAGE_KEYS.accessToken, 'abc.def/ghi+=');
  const url = new URL(getTraceWebSocketUrl('trace_123'));
  assert.match(url.protocol, /^wss?:$/);
  assert.equal(url.pathname.endsWith('/api/ws/trace/trace_123'), true);
  assert.equal(url.searchParams.get('token'), 'abc.def/ghi+=');
});

test('no token stored means no token parameter', () => {
  store.clear();
  const url = new URL(getTraceWebSocketUrl('trace_123'));
  assert.equal(url.searchParams.has('token'), false);
});

test('empty trace id still returns empty string', () => {
  assert.equal(getTraceWebSocketUrl(''), '');
});

test('a relative /api base does not double the /api segment', async () => {
  const { execFileSync } = await import('node:child_process');
  const script = `
    globalThis.localStorage = { getItem: () => 'tok', setItem() {}, removeItem() {} };
    globalThis.window = { location: { protocol: 'https:', host: 'nova.example' } };
    const { getTraceWebSocketUrl } = await import('./src/services/http.js');
    process.stdout.write(getTraceWebSocketUrl('t1'));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, VITE_BACKEND_URL: '/api' },
  }).toString();
  assert.equal(out, 'wss://nova.example/api/ws/trace/t1?token=tok');
});
