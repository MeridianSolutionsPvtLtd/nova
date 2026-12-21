// Mocked-fetch CONTRACT tests for the password-reset API functions.
// These verify the request shape against the backend contract
// (AI-Arena/routers/auth.py); they do NOT hit a real backend.
import assert from 'node:assert/strict';
import test from 'node:test';
import { apiForgotPassword, apiResetPassword } from '../src/services/auth.api.js';

function mockFetch(response) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return response;
  };
  return calls;
}

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test('apiForgotPassword POSTs {email} to /api/auth/forgot-password', async () => {
  const calls = mockFetch({
    ok: true,
    json: async () => ({ message: 'If an account exists for that email, a password-reset link will be sent.' }),
  });
  const data = await apiForgotPassword('  user@example.com ');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/auth\/forgot-password$/);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].options.body), { email: 'user@example.com' });
  assert.match(data.message, /If an account exists/);
});

test('apiForgotPassword surfaces 422 validation detail', async () => {
  mockFetch({ ok: false, status: 422, json: async () => ({ detail: [{ msg: 'value is not a valid email address' }] }) });
  await assert.rejects(() => apiForgotPassword('nope'), /not a valid email/);
});

test('apiForgotPassword falls back to a safe message on non-JSON errors', async () => {
  mockFetch({ ok: false, status: 502, json: async () => { throw new Error('bad json'); } });
  await assert.rejects(() => apiForgotPassword('a@b.co'), /Could not process the request/);
});

test('apiResetPassword POSTs exactly {token, new_password}', async () => {
  const calls = mockFetch({ ok: true, json: async () => ({ message: 'Password reset successfully.' }) });
  const data = await apiResetPassword('tok_123', 'NewPassw0rd!');
  assert.match(calls[0].url, /\/api\/auth\/reset-password$/);
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), { token: 'tok_123', new_password: 'NewPassw0rd!' });
  assert.equal(data.message, 'Password reset successfully.');
});

test('apiResetPassword exposes status 400 for invalid/expired/used tokens', async () => {
  mockFetch({ ok: false, status: 400, json: async () => ({ detail: 'The reset link is invalid or has expired.' }) });
  await assert.rejects(
    () => apiResetPassword('bad', 'NewPassw0rd!'),
    (err) => err.status === 400 && /invalid or has expired/.test(err.message)
  );
});

test('password-reset calls never touch token storage', async () => {
  const store = { setItem: () => assert.fail('storage written'), getItem: () => null, removeItem: () => {} };
  globalThis.localStorage = store;
  mockFetch({ ok: true, json: async () => ({ message: 'ok' }) });
  await apiForgotPassword('a@b.co');
  await apiResetPassword('t', 'NewPassw0rd!');
  delete globalThis.localStorage;
});
