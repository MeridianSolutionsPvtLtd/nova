// Shared helpers for per-chat (5 files) and daily (10 files) upload limits,
// batch upload error formatting, and X-Daily-File-Remaining quota updates.

export const MAX_FILES_PER_CHAT = 5;
export const DEFAULT_DAILY_FILE_LIMIT = 10;
export const QUOTA_EXHAUSTED_MESSAGE = 'Your quota has been finished.';
export const CHAT_LIMIT_REACHED_MESSAGE = 'Maximum 5 files allowed per chat.';

/**
 * Extract and normalize `daily_files` from GET /api/auth/usage response.
 * Shape: { allowed, used, limit, remaining, is_exempt }
 */
export function normalizeDailyFilesUsage(usageResponse) {
  const raw = usageResponse?.daily_files;
  if (!raw || typeof raw !== 'object') return null;

  const isExempt = Boolean(raw.is_exempt);
  const limit = Number.isFinite(Number(raw.limit)) ? Number(raw.limit) : DEFAULT_DAILY_FILE_LIMIT;
  const remaining = Number.isFinite(Number(raw.remaining))
    ? Math.max(0, Number(raw.remaining))
    : Math.max(0, limit - (Number(raw.used) || 0));
  const used = Number.isFinite(Number(raw.used))
    ? Math.max(0, Number(raw.used))
    : Math.max(0, limit - remaining);
  const allowed = raw.allowed !== undefined ? Boolean(raw.allowed) : (isExempt || remaining > 0);

  return {
    allowed,
    used,
    limit,
    remaining,
    is_exempt: isExempt,
  };
}

/**
 * Update daily_files state from an X-Daily-File-Remaining response header value.
 */
export function applyDailyRemainingUpdate(prevDailyFiles, remaining) {
  if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0) {
    return prevDailyFiles || null;
  }
  const safeRemaining = Math.floor(remaining);
  const limit = prevDailyFiles?.limit ?? DEFAULT_DAILY_FILE_LIMIT;
  const isExempt = Boolean(prevDailyFiles?.is_exempt);
  const used = typeof limit === 'number' ? Math.max(0, limit - safeRemaining) : (prevDailyFiles?.used ?? 0);

  return {
    allowed: isExempt || safeRemaining > 0,
    used,
    limit,
    remaining: safeRemaining,
    is_exempt: isExempt,
  };
}

/** True when the user's daily file quota is exhausted and they are not exempt. */
export function isDailyFileQuotaExhausted(dailyFiles) {
  return Boolean(dailyFiles && dailyFiles.remaining === 0 && !dailyFiles.is_exempt);
}

/**
 * Count unique files attached in the current chat/thread (persisted messages + pending drafts).
 * Deduplicates by `file_id` / `id` when available so re-referenced files aren't double-counted.
 */
export function countUniqueChatFiles(messages = [], pendingFiles = []) {
  const seenIds = new Set();
  let unkeyedCount = 0;

  const tallyList = (list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item) continue;
      const id = typeof item === 'string' ? item : (item.file_id || item.id);
      if (id) {
        seenIds.add(String(id));
      } else {
        unkeyedCount += 1;
      }
    }
  };

  if (Array.isArray(messages)) {
    for (const msg of messages) {
      if (!msg) continue;
      tallyList(msg.attachments || msg.files || msg.metadata?.attachments);
    }
  }
  tallyList(pendingFiles);

  return seenIds.size + unkeyedCount;
}

/**
 * Format partial-failure errors returned in HTTP 200 batch upload responses:
 * prefers `result.message` and/or each `errors[i].detail`.
 */
export function formatBatchUploadErrors(result) {
  const payload = result?.data && !result?.errors ? result.data : result;
  const errors = Array.isArray(payload?.errors) ? payload.errors : [];
  if (errors.length === 0) return null;

  const details = errors
    .map((err) => {
      if (!err) return null;
      if (typeof err === 'string') return err;
      const detail = err.detail || err.message || err.code || 'Upload failed';
      if (err.filename && !String(detail).includes(err.filename)) {
        return `${err.filename}: ${detail}`;
      }
      return detail;
    })
    .filter(Boolean);

  const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
  if (message) {
    const missingDetails = details.filter((d) => !message.includes(d));
    return missingDetails.length > 0 ? `${message} (${missingDetails.join('; ')})` : message;
  }

  return details.join('; ') || 'Some files failed to upload.';
}

/** Extract user-facing error message from an upload error (400/429 detail or Error.message). */
export function getUploadErrorMessage(err, fallback = 'File upload failed') {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  return err.detail || err.message || fallback;
}
