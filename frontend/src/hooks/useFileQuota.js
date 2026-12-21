import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiGetUsage } from '../services/auth.api';
import { DAILY_FILE_REMAINING_EVENT } from '../services/http';
import {
  normalizeDailyFilesUsage,
  applyDailyRemainingUpdate,
  isDailyFileQuotaExhausted,
} from '../utils/fileQuotaUtils';

/**
 * Tracks the signed-in user's daily file upload quota from GET /api/auth/usage
 * and keeps remaining count synchronized with X-Daily-File-Remaining headers.
 */
export function useFileQuota() {
  const { isAuthenticated } = useAuth();
  const [dailyFiles, setDailyFiles] = useState(null);

  const refreshUsage = useCallback(async () => {
    if (!isAuthenticated) {
      setDailyFiles(null);
      return null;
    }
    try {
      const usage = await apiGetUsage();
      const normalized = normalizeDailyFilesUsage(usage);
      setDailyFiles(normalized);
      return normalized;
    } catch {
      return null;
    }
  }, [isAuthenticated]);

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleRemainingEvent = (ev) => {
      const remaining = ev?.detail?.remaining;
      if (typeof remaining === 'number') {
        setDailyFiles((prev) => applyDailyRemainingUpdate(prev, remaining));
      }
    };
    window.addEventListener(DAILY_FILE_REMAINING_EVENT, handleRemainingEvent);
    return () => window.removeEventListener(DAILY_FILE_REMAINING_EVENT, handleRemainingEvent);
  }, []);

  const isDailyQuotaExhausted = isDailyFileQuotaExhausted(dailyFiles);

  return {
    dailyFiles,
    isDailyQuotaExhausted,
    refreshUsage,
  };
}
