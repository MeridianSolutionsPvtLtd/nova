import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apiUploadFile, apiRunAgent } from '../src/services/agents.api.js';
import { uploadToArenaChat } from '../src/services/chats.api.js';
import { apiGetUsage } from '../src/services/auth.api.js';
import { DAILY_FILE_REMAINING_EVENT } from '../src/services/http.js';
import {
  MAX_FILES_PER_CHAT,
  QUOTA_EXHAUSTED_MESSAGE,
  CHAT_LIMIT_REACHED_MESSAGE,
  normalizeDailyFilesUsage,
  applyDailyRemainingUpdate,
  isDailyFileQuotaExhausted,
  countUniqueChatFiles,
  formatBatchUploadErrors,
  getUploadErrorMessage,
} from '../src/utils/fileQuotaUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

if (typeof globalThis.window === 'undefined') {
  const listeners = new Map();
  globalThis.window = {
    addEventListener: (type, cb) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(cb);
    },
    removeEventListener: (type, cb) => {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent: (ev) => {
      for (const cb of listeners.get(ev.type) || []) cb(ev);
      return true;
    },
  };
}

test('apiUploadFile batches multiple files in one FormData under "files" with chat_id and thread_id', async () => {
  const origFetch = globalThis.fetch;
  let calls = 0;
  let capturedUrl = null;
  let capturedBody = null;

  globalThis.fetch = async (url, opts) => {
    calls += 1;
    capturedUrl = url;
    capturedBody = opts.body;
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'X-Daily-File-Remaining': '7' }),
      json: async () => ({
        files: [
          { file_id: 'f_1', filename: 'a.pdf' },
          { file_id: 'f_2', filename: 'b.csv' },
        ],
        errors: [],
      }),
    };
  };

  let receivedRemaining = null;
  const onRemaining = (ev) => {
    receivedRemaining = ev.detail.remaining;
  };
  globalThis.window.addEventListener(DAILY_FILE_REMAINING_EVENT, onRemaining);

  try {
    const fileA = new Blob(['hello'], { type: 'text/plain' });
    const fileB = new Blob(['world'], { type: 'text/csv' });
    const res = await apiUploadFile([fileA, fileB], {
      chatId: 'chat_123',
      threadId: 'th_456',
    });

    assert.equal(calls, 1, 'Must fire a single batch POST request');
    assert.ok(capturedUrl.endsWith('/api/agents/files'));
    assert.ok(capturedBody instanceof FormData);
    assert.equal(capturedBody.getAll('files').length, 2);
    assert.equal(capturedBody.get('chat_id'), 'chat_123');
    assert.equal(capturedBody.get('thread_id'), 'th_456');
    assert.equal(res.files.length, 2);
    assert.equal(receivedRemaining, 7);
  } finally {
    globalThis.window.removeEventListener(DAILY_FILE_REMAINING_EVENT, onRemaining);
    globalThis.fetch = origFetch;
  }
});

test('apiUploadFile surfaces 400 and 429 detail immediately and emits 0 on quota exhaustion', async () => {
  const origFetch = globalThis.fetch;

  globalThis.fetch = async () => ({
    ok: false,
    status: 400,
    headers: new Headers(),
    json: async () => ({ detail: 'Maximum 5 files allowed per chat.' }),
  });

  try {
    await assert.rejects(
      () => apiUploadFile([new Blob(['x'])]),
      (err) => err.status === 400 && err.message === 'Maximum 5 files allowed per chat.' && err.detail === 'Maximum 5 files allowed per chat.'
    );
  } finally {
    globalThis.fetch = origFetch;
  }

  let receivedRemaining = null;
  const onRemaining = (ev) => {
    receivedRemaining = ev.detail.remaining;
  };
  globalThis.window.addEventListener(DAILY_FILE_REMAINING_EVENT, onRemaining);

  globalThis.fetch = async () => ({
    ok: false,
    status: 429,
    headers: new Headers({ 'X-Daily-File-Remaining': '0' }),
    json: async () => ({ detail: 'Your quota has been finished.' }),
  });

  try {
    await assert.rejects(
      () => apiUploadFile([new Blob(['x'])]),
      (err) => err.status === 429 && err.message === 'Your quota has been finished.'
    );
    assert.equal(receivedRemaining, 0);
  } finally {
    globalThis.window.removeEventListener(DAILY_FILE_REMAINING_EVENT, onRemaining);
    globalThis.fetch = origFetch;
  }
});

test('formatBatchUploadErrors handles HTTP 200 partial errors with message and per-file details', () => {
  const formatted = formatBatchUploadErrors({
    files: [{ file_id: 'f1', filename: 'ok.pdf' }],
    message: 'Some files could not be uploaded.',
    errors: [
      { filename: 'bad.exe', detail: 'Not able to upload the file bad.exe: unsupported type' },
    ],
  });
  assert.ok(formatted.includes('Some files could not be uploaded.'));
  assert.ok(formatted.includes('Not able to upload the file bad.exe: unsupported type'));

  const detailOnly = formatBatchUploadErrors({
    files: [],
    errors: [{ filename: 'big.zip', detail: 'File exceeds limit' }],
  });
  assert.equal(detailOnly, 'big.zip: File exceeds limit');
  assert.equal(getUploadErrorMessage({ detail: 'Maximum 5 files allowed per chat.' }), 'Maximum 5 files allowed per chat.');
});

test('uploadToArenaChat sends FormData without JSON Content-Type and surfaces 400/429 detail', async () => {
  const origFetch = globalThis.fetch;
  let capturedHeaders = null;

  globalThis.fetch = async (url, opts) => {
    capturedHeaders = opts.headers;
    return {
      ok: false,
      status: 429,
      headers: new Headers({ 'X-Daily-File-Remaining': '0' }),
      json: async () => ({ detail: 'Your quota has been finished.' }),
    };
  };

  try {
    await assert.rejects(
      () => uploadToArenaChat('chat_99', new Blob(['data'])),
      (err) => err.status === 429 && err.message === 'Your quota has been finished.'
    );
    assert.equal(capturedHeaders['Content-Type'], undefined, 'FormData upload must not force application/json');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('apiGetUsage & quota helpers track daily_files and per-chat 5-file limits accurately', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.ok(url.endsWith('/api/auth/usage'));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        daily_files: {
          allowed: true,
          used: 4,
          limit: 10,
          remaining: 6,
          is_exempt: false,
        },
      }),
    };
  };

  try {
    const usage = await apiGetUsage();
    const df = normalizeDailyFilesUsage(usage);
    assert.deepEqual(df, {
      allowed: true,
      used: 4,
      limit: 10,
      remaining: 6,
      is_exempt: false,
    });
    assert.equal(isDailyFileQuotaExhausted(df), false);

    const exhausted = applyDailyRemainingUpdate(df, 0);
    assert.equal(exhausted.remaining, 0);
    assert.equal(exhausted.used, 10);
    assert.equal(exhausted.allowed, false);
    assert.equal(isDailyFileQuotaExhausted(exhausted), true);

    const exemptExhausted = { ...exhausted, is_exempt: true, allowed: true };
    assert.equal(isDailyFileQuotaExhausted(exemptExhausted), false);
  } finally {
    globalThis.fetch = origFetch;
  }

  const chatCount = countUniqueChatFiles(
    [
      { role: 'user', attachments: [{ file_id: 'f1' }, { file_id: 'f2' }] },
      { role: 'user', attachments: [{ file_id: 'f2' }, { file_id: 'f3' }] },
    ],
    [{ file_id: 'f4' }, { file_id: 'f5' }]
  );
  assert.equal(chatCount, MAX_FILES_PER_CHAT);
  assert.equal(QUOTA_EXHAUSTED_MESSAGE, 'Your quota has been finished.');
  assert.equal(CHAT_LIMIT_REACHED_MESSAGE, 'Maximum 5 files allowed per chat.');
});

test('apiRunAgent forwards chat_id when provided', async () => {
  const origFetch = globalThis.fetch;
  let capturedBody = null;

  globalThis.fetch = async (_url, opts) => {
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ response: 'Done', thread_id: 'th_1', chat_id: 'chat_1' }),
    };
  };

  try {
    await apiRunAgent('agent_1', 'Analyze file', '', 'th_1', null, ['f1'], 'chat_1');
    assert.equal(capturedBody.chat_id, 'chat_1');
    assert.equal(capturedBody.thread_id, 'th_1');
    assert.deepEqual(capturedBody.file_ids, ['f1']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('useSendMessage persists failed user and error assistant turns via PUT /api/chats/{chat_id}', () => {
  const src = fs.readFileSync(path.join(rootDir, 'src/features/chats/hooks/useSendMessage.js'), 'utf8');
  assert.ok(src.includes('userPersisted'), 'Tracks whether user message was already persisted');
  assert.ok(src.includes('updateArenaChat(chatId, { message: errorMsg })'), 'Persists assistant error message via PUT /api/chats/{chat_id}');
  assert.ok(src.includes('updateArenaChat(chatId, { message: userMsg })'), 'Persists user message via PUT /api/chats/{chat_id}');
});

test('Chat.jsx and Composer.jsx do not loop per-file uploads and enforce quota UI', () => {
  const chatSrc = fs.readFileSync(path.join(rootDir, 'src/pages/Chat.jsx'), 'utf8');
  const composerSrc = fs.readFileSync(path.join(rootDir, 'src/features/chats/components/Composer.jsx'), 'utf8');

  assert.ok(!chatSrc.includes('for (const file of files)'), 'Chat.jsx must batch all selected files in one request');
  assert.ok(chatSrc.includes('apiUploadFile(files, { threadId, chatId: agentChatId })'), 'Chat.jsx passes batch files + threadId/chatId');
  assert.ok(chatSrc.includes('isAttachBlocked'), 'Chat.jsx disables attach when chat or daily limit reached');
  assert.ok(composerSrc.includes('apiUploadFile(files, { chatId })'), 'Composer.jsx passes batch files + chatId');
  assert.ok(composerSrc.includes('isAttachBlocked'), 'Composer.jsx disables attach when chat or daily limit reached');
});
