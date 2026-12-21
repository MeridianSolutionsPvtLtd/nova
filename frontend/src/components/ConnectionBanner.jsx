import React, { useCallback, useEffect, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { API_BASE } from '../config/env';

const CHECK_INTERVAL_MS = 30000;
const TIMEOUT_MS = 8000;

/** Tells the user when the server cannot be reached, instead of showing silently empty pages. */
export default function ConnectionBanner() {
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      // Any HTTP response means the server is reachable; only network failures count
      await fetch(`${API_BASE.replace(/\/api$/, '')}/api/health`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [check]);

  if (!offline) return null;

  return (
    <div role="status" className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 sm:px-6 py-2 text-xs text-amber-800">
      <WifiOff size={14} className="shrink-0" />
      <span className="flex-1">Can’t reach the server. Your data may be missing or out of date.</span>
      <button
        type="button"
        onClick={check}
        disabled={checking}
        className="inline-flex items-center gap-1.5 font-semibold hover:underline disabled:opacity-60 cursor-pointer"
      >
        <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
        Retry
      </button>
    </div>
  );
}
