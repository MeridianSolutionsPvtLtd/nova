import React, { useEffect, useRef } from 'react';
import { Check, Loader2, Sparkles, MessageSquare, FileCheck2, Wrench, ChevronRight, Users } from 'lucide-react';

const STATUS = {
  complete: {
    label: 'Complete',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    card: 'border-emerald-200',
    node: 'border-emerald-500 bg-emerald-50 text-emerald-700',
  },
  running: {
    label: 'Running',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    card: 'border-amber-500 shadow-[0_0_32px_rgb(245_158_11/0.22)]',
    node: 'border-amber-500 bg-amber-50 text-amber-700 shadow-[0_0_18px_rgb(245_158_11/0.5)]',
  },
  queued: {
    label: 'Queued',
    badge: 'border-border bg-surface-muted text-text-muted',
    card: 'border-border',
    node: 'border-border bg-surface text-text-muted',
  },
};

const CSS = `
  .flow-link { position: relative; width: 2px; background: var(--color-border); overflow: hidden; }
  .flow-link[data-state='done'] { background: var(--color-primary); }
  .flow-link[data-state='live']::after {
    content: ''; position: absolute; inset: -100% 0 0;
    background: repeating-linear-gradient(transparent 0 6px, #f59e0b 6px 14px);
    height: 300%; animation: flow-stream 0.9s linear infinite;
  }
  @keyframes flow-stream { to { transform: translateY(14px); } }
`;

/** Vertical connector between two stages; `ml-5` keeps it centred under the step markers. */
function Link({ state }) {
  return <div className="flow-link ml-5 h-7" data-state={state} aria-hidden="true" />;
}

function Endpoint({ icon: Icon, label, hint, active }) {
  return (
    <div className="flex items-center gap-4">
      <span
        className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border ${
          active ? 'border-accent bg-primary-light text-accent' : 'border-border bg-surface text-text-muted'
        }`}
      >
        <Icon size={17} />
      </span>
      <div>
        <p className="font-mono text-[10px] uppercase tracking-wider text-text-muted">{label}</p>
        <p className="text-xs text-text-secondary">{hint}</p>
      </div>
    </div>
  );
}

/**
 * Collaboration map for a mission: request → orchestrator → specialists → answer.
 * Status comes from liveMission; selecting a stage opens that scope.
 */
export default function CollaborationFlowCanvas({
  crewRoles = [],
  liveMission,
  onSelectScope,
  selectedScope,
  toolNames = {},
  activeTool,
  /** Fill parent flex region (mission workspace) */
  variant = 'default',
}) {
  const workspace = variant === 'workspace';
  const pipelineBlocksCrew = ['planning', 'compiling', 'validating'].includes(
    liveMission?.pipelinePhase
  );
  const phase = liveMission?.phase;
  const completed = new Set(liveMission?.completedRoles || []);
  const activeRole = liveMission?.activeRole;
  const highlight = liveMission?.sidebarHighlight;
  const totalCrew = crewRoles.length;
  const doneCount = crewRoles.filter((r) => completed.has(r.role)).length;
  const percent = phase === 'done' ? 100 : totalCrew ? Math.round((doneCount / totalCrew) * 100) : 0;

  // Keep the working stage in view as the mission moves down the map
  const listRef = useRef(null);
  useEffect(() => {
    listRef.current?.querySelector('[data-running="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeRole, highlight, phase]);

  function overviewStatus() {
    if (phase === 'done') return 'complete';
    if (highlight === '_audit') return 'running';
    if (pipelineBlocksCrew && phase === 'running') return 'running';
    if (completed.size > 0 && totalCrew > 0) return 'complete';
    if (phase === 'running' && !pipelineBlocksCrew && !activeRole && completed.size === 0)
      return 'running';
    return 'queued';
  }

  function crewStatus(role) {
    if (completed.has(role)) return 'complete';
    if (!pipelineBlocksCrew && phase === 'running' && activeRole === role) return 'running';
    return 'queued';
  }

  const linkState = (status) => (status === 'running' ? 'live' : status === 'complete' ? 'done' : 'idle');

  if (totalCrew === 0) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface/60 p-8 text-center">
        <div className="orb mb-4 h-14 w-14">
          <Users size={22} />
        </div>
        <h3 className="mb-1 text-base">No crew to map yet</h3>
        <p className="max-w-sm text-sm leading-relaxed text-text-secondary">
          Add sub-agents in <span className="font-semibold text-primary">Settings</span> to see the
          collaboration map. Single-agent missions show orchestration only.
        </p>
      </div>
    );
  }

  const stages = [
    {
      key: 'Overview',
      title: 'Mission Overview',
      kind: 'Orchestrator',
      description: 'Plans the work, hands it to each specialist and checks the result.',
      tools: [],
      status: overviewStatus(),
    },
    ...crewRoles.map((r, i) => ({
      key: r.role,
      title: r.role,
      kind: `Step ${i + 1} of ${totalCrew}`,
      description: r.goal,
      tools: r.assigned_tools || r.tools || [],
      status: crewStatus(r.role),
    })),
  ];

  const toolLabel = (tool) => {
    const id = typeof tool === 'string' ? tool : tool?.name || tool?.tool_id || tool?.capability_id;
    return String(toolNames[id] || id || '').replace(/_/g, ' ');
  };

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-border bg-surface/50 backdrop-blur-sm ${
        workspace ? 'flex min-h-0 min-w-0 flex-1 flex-col' : ''
      }`}
    >
      <style>{CSS}</style>

      {/* Header with overall progress */}
      <div className="relative shrink-0 border-b border-border bg-surface/80 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Collaboration flow</p>
            <p className="mt-1 text-xs text-text-secondary" aria-live="polite">
              {phase === 'done'
                ? 'Mission complete'
                : phase === 'running'
                  ? liveMission?.pipelineLabel || (activeRole ? `${activeRole} is working` : 'Orchestrating')
                  : 'Select a stage to open its conversation'}
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-text-secondary">
            {doneCount}/{totalCrew} specialists · {percent}%
          </span>
        </div>
        <span className="absolute inset-x-0 bottom-0 h-0.5" aria-hidden="true">
          <span
            className="block h-full bg-primary transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </span>
      </div>

      <div className={`custom-scrollbar overflow-y-auto px-4 py-6 sm:px-6 ${workspace ? 'min-h-0 flex-1' : ''}`}>
        <div className="mx-auto max-w-2xl">
          <Endpoint icon={MessageSquare} label="Request" hint="Your instruction" active={Boolean(phase)} />
          <Link state={phase ? 'done' : 'idle'} />

          <ol ref={listRef}>
            {stages.map((stage, index) => {
              const style = STATUS[stage.status];
              const isOrchestrator = index === 0;
              const selected = selectedScope === stage.key;
              const showTool = stage.status === 'running' && activeTool;
              return (
                <li key={stage.key} data-running={stage.status === 'running'}>
                  {index > 0 && <Link state={linkState(stage.status)} />}
                  <div className="flex items-stretch gap-4">
                    <div className="flex w-[42px] shrink-0 items-center justify-center">
                      <span
                        className={`flex h-[42px] w-[42px] items-center justify-center rounded-full border-2 font-mono text-xs font-semibold transition-all ${
                          isOrchestrator && stage.status === 'queued' ? 'orb border-transparent' : style.node
                        }`}
                      >
                        {stage.status === 'running' ? (
                          <Loader2 size={17} className="animate-spin" />
                        ) : stage.status === 'complete' ? (
                          <Check size={17} />
                        ) : isOrchestrator ? (
                          <Sparkles size={17} />
                        ) : (
                          index
                        )}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectScope?.(stage.key)}
                      aria-pressed={selected}
                      className={`group min-w-0 flex-1 rounded-2xl border bg-surface p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/60 cursor-pointer ${style.card} ${
                        selected ? 'ring-1 ring-primary' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                        <div className="min-w-0 flex-1 basis-32">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-text-muted">{stage.kind}</p>
                          <p className="mt-0.5 truncate font-display text-sm font-semibold text-text-primary" title={stage.title}>
                            {stage.title}
                          </p>
                        </div>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${style.badge}`}>
                            {style.label}
                          </span>
                          <ChevronRight size={15} className="text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                        </span>
                      </div>

                      {stage.description && (
                        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-text-secondary">{stage.description}</p>
                      )}

                      {(stage.tools.length > 0 || showTool) && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {showTool && (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                              <Wrench size={10} className="animate-pulse" />
                              Using {activeTool}
                            </span>
                          )}
                          {stage.tools.map((tool, i) => (
                            <span
                              key={`${toolLabel(tool)}-${i}`}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[10px] capitalize text-text-secondary"
                            >
                              <Wrench size={10} className="text-text-muted" />
                              {toolLabel(tool)}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <Link state={phase === 'done' ? 'done' : 'idle'} />
          <Endpoint
            icon={FileCheck2}
            label="Answer"
            hint={phase === 'done' ? 'Delivered to the chat' : 'Waiting for the mission to finish'}
            active={phase === 'done'}
          />
        </div>
      </div>
    </div>
  );
}
