import React, { useState } from 'react';
import { Users, ChevronDown, ChevronUp, Zap } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatAgentToolOutputForMarkdown } from '../utils/formatAgentToolOutput';

/**
 * Post-turn recap on the assistant message (full outputs). Sidebar shows live trace during the run.
 */
export default function CollaborationTimeline({ collaboration, crewRoles = [] }) {
  const [open, setOpen] = useState(true);

  const sequence = collaboration?.agent_sequence || [];
  const steps = collaboration?.steps || [];

  if (!collaboration) return null;
  const hasVisual = steps.length > 0 || sequence.length > 0;
  if (!hasVisual) return null;

  const rolesFromSteps = [];
  for (const s of steps) {
    const r = s?.role;
    if (r && !rolesFromSteps.includes(r)) rolesFromSteps.push(r);
  }
  const roleLine =
    rolesFromSteps.length > 0
      ? rolesFromSteps.join(' → ')
      : sequence.length > 0
        ? [...new Set(sequence)].join(' → ')
        : (crewRoles || []).map((r) => r.role).filter(Boolean).join(' → ') || '';

  return (
    <div className="mb-5 rounded-2xl border border-border bg-surface shadow-xs overflow-hidden animate-in fade-in duration-300">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-surface-subtle transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-xs">
            <Users size={17} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-primary">Mission recap</p>
            <p className="text-sm font-semibold text-text-primary truncate">
              {steps.length} step{steps.length !== 1 ? 's' : ''}
              {sequence.length ? ` · ${sequence.length} role transition${sequence.length !== 1 ? 's' : ''}` : ''}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-text-secondary">
          {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </div>
      </button>

      {open && (
        <div className="px-5 pb-5 space-y-3.5 border-t border-border bg-surface-subtle/30">
          {roleLine && (
            <div className="pt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <Zap size={13} className="text-amber-500 shrink-0" />
              <span className="font-bold uppercase tracking-wider text-[10px] text-text-muted">Flow</span>
              <span className="text-text-primary font-semibold">{roleLine}</span>
            </div>
          )}

          {steps.length > 0 && (
            <div className="rounded-xl border border-border bg-surface divide-y divide-border/60">
              {steps.map((s, i) => (
                <details key={i} className="group">
                  <summary className="cursor-pointer px-4 py-3 flex items-center gap-3 list-none [&::-webkit-details-marker]:hidden hover:bg-surface-subtle/50 transition-colors">
                    <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-primary-light text-[11px] font-bold text-primary border border-primary/20">
                      {s.step ?? i + 1}
                    </span>
                    <span className="text-xs font-semibold text-text-primary flex-1 line-clamp-2">
                      {s.task || 'Step'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-text-secondary shrink-0 group-open:rotate-180 transition-transform" />
                  </summary>
                  <div className="px-4 pb-3 pt-0">
                    <div className="text-[13px] leading-relaxed text-text-primary bg-surface-subtle/60 rounded-lg p-3 border border-border/60 max-h-64 overflow-y-auto">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          table: ({ node, ...props }) => (
                            <div className="overflow-x-auto my-3">
                              <table className="w-full border-collapse border border-border/60 text-[12px]" {...props} />
                            </div>
                          ),
                          th: ({ node, ...props }) => (
                            <th className="border border-border/60 bg-surface px-2 py-1.5 font-bold text-left" {...props} />
                          ),
                          td: ({ node, ...props }) => (
                            <td className="border border-border/60 px-2 py-1.5" {...props} />
                          ),
                          h3: ({ node, ...props }) => <h3 className="text-[13px] font-black mb-2 mt-1 text-text-primary" {...props} />,
                          p: ({ node, ...props }) => <p className="mb-2 last:mb-0 whitespace-pre-wrap" {...props} />,
                          code: ({ node, inline, ...props }) =>
                            inline ? (
                              <code className="bg-primary/10 text-primary px-1 rounded text-[12px] font-mono" {...props} />
                            ) : (
                              <code
                                className="block ink bg-slate-900 text-slate-100 p-3 rounded-lg text-[11px] overflow-x-auto my-2 font-mono whitespace-pre"
                                {...props}
                              />
                            ),
                        }}
                      >
                        {formatAgentToolOutputForMarkdown(s.output_preview || '') || '—'}
                      </ReactMarkdown>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
