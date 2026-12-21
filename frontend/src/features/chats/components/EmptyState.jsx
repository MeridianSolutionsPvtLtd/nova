import React from 'react';
import { Sparkles } from 'lucide-react';
import { SUGGESTIONS } from '../constants';

// Shown when no messages exist yet. Suggestion chips prefill the composer.
export default function EmptyState({ onPick }) {
  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-8">
      <div className="max-w-2xl mx-auto h-full flex flex-col items-center justify-center text-center py-12">
        <div className="orb orb-hero w-20 h-20 mb-8">
          <Sparkles size={32} />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-text-primary mb-2">How can Nova assist you today?</h2>
        <p className="text-sm text-text-secondary mb-8 max-w-md">
          Start a conversation or choose a workflow prompt below to begin.
        </p>
        <div className="grid sm:grid-cols-2 gap-3 w-full">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => onPick(s)}
              className="text-left px-4 py-3 rounded-xl border border-border bg-surface hover:border-primary/40 hover:bg-primary-light text-sm text-text-secondary hover:text-text-primary transition-all cursor-pointer shadow-xs"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
