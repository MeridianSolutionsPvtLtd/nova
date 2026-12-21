import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copies a reply to the clipboard and confirms briefly. */
export default function CopyButton({ text, className = '' }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch (err) {
      console.error('Copy failed:', err);
    }
  };

  const Icon = copied ? Check : Copy;

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-text-muted hover:text-text-primary hover:bg-surface-muted transition-colors cursor-pointer ${className}`}
      aria-label="Copy reply"
    >
      <Icon size={12} className={copied ? 'text-accent' : ''} />
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}
