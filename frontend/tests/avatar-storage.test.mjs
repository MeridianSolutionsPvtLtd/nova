import { test } from 'node:test';
import assert from 'node:assert/strict';

// Avatars are saved on the user profile (server) and cached locally.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const events = [];
globalThis.window = { dispatchEvent: (e) => events.push(e.type) };
const { loadAvatar, saveAvatar, DEFAULT_AVATAR } = await import('../src/utils/avatars.js');

const me = { id: 'u1', email: 'Me@Example.test', name: 'Me' };
const robot = { kind: 'character', id: 'robot' };
const mutant = { kind: 'mutant', seed: 'abc123' };

test('default when nothing is saved', () => {
  store.clear();
  assert.deepEqual(loadAvatar(me), DEFAULT_AVATAR);
});

test('server avatar from the login profile wins (new browser)', () => {
  store.clear();
  localStorage.setItem('meridian_user', JSON.stringify({ ...me, email: 'me@example.test', avatar: robot }));
  assert.deepEqual(loadAvatar(me), robot);
});

test('older local-only choice is still used when the profile has none', () => {
  store.clear();
  localStorage.setItem('meridian_user', JSON.stringify(me));
  localStorage.setItem('nova_avatar:me@example.test', JSON.stringify(mutant));
  assert.deepEqual(loadAvatar(me), mutant);
});

test('saving sends it to the server and updates the cached profile', async () => {
  store.clear();
  localStorage.setItem('meridian_user', JSON.stringify(me));
  const sent = [];
  await saveAvatar(me, robot, async (a) => sent.push(a));
  assert.deepEqual(sent, [robot]);
  assert.deepEqual(JSON.parse(localStorage.getItem('meridian_user')).avatar, robot);
  assert.deepEqual(loadAvatar(me), robot);
  assert.ok(events.includes('nova-avatar-change'));
});

test('a failed server save still shows locally but reports the error', async () => {
  store.clear();
  localStorage.setItem('meridian_user', JSON.stringify(me));
  await assert.rejects(saveAvatar(me, mutant, async () => { throw new Error('offline'); }), /offline/);
  assert.deepEqual(loadAvatar(me), mutant);
});

test("another user's cached profile is ignored", () => {
  store.clear();
  localStorage.setItem('meridian_user', JSON.stringify({ id: 'u2', email: 'other@example.test', avatar: robot }));
  assert.deepEqual(loadAvatar(me), DEFAULT_AVATAR);
});
