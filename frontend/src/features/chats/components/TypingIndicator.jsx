import React from 'react';
import { Sparkles } from 'lucide-react';

// Assistant "thinking" placeholder shown while a reply is in flight.
// Bouncing-dots treatment matches the agent chat's reasoning indicator.
export default function TypingIndicator() {
  return (
    <div className="flex gap-3 sm:gap-4 animate-in fade-in duration-300">
      <div className="orb h-9 w-9">
        <Sparkles size={16} className="animate-pulse" />
      </div>
      <div className="bubble-ai px-5 py-3.5 flex items-center gap-3" role="status">
        <div className="flex gap-1.5">
          <div className="w-2 h-2 bg-primary/60 rounded-full animate-bounce"></div>
          <div className="w-2 h-2 bg-primary/60 rounded-full animate-bounce [animation-delay:0.2s]"></div>
          <div className="w-2 h-2 bg-primary/60 rounded-full animate-bounce [animation-delay:0.4s]"></div>
        </div>
        <span className="text-xs font-semibold text-text-secondary tracking-wide">Nova is reasoning…</span>
      </div>
    </div>
  );
}
