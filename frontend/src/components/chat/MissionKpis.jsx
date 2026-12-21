import React from 'react';
import { Users, CheckCircle2, Activity, Wrench, Zap, Database, ShieldCheck, Clock } from 'lucide-react';
import ScrollRow from '../ScrollRow';

function Kpi({ label, value, hint, tone = 'idle', progress, accent = 'indigo' }) {
  return (
    <div
      data-tone={tone}
      className={`stat-card tone-${accent} relative shrink-0 xl:min-w-0`}
      title={hint ? `${label}: ${hint}` : label}
    >
      <dt className="truncate">{label}</dt>
      <dd className="truncate">{value}</dd>
      {progress != null && (
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-muted" aria-hidden="true">
          <span
            className="block h-full bg-primary transition-[width] duration-500"
            style={{ width: `${progress}%` }}
          />
        </span>
      )}
    </div>
  );
}

/** Run telemetry for an agent workspace, laid out as one compact strip. */
export default function MissionKpis({
  subAgents,
  completed,
  running,
  activeRole,
  activeTool,
  toolCount,
  runTokens,
  totalTokens,
  confidence,
  elapsed,
  isRunning,
  isDone,
}) {
  return (
    <ScrollRow
      as="dl"
      id="mission-metrics"
      aria-label="Mission metrics"
      wrapperClassName="pb-2"
      className="flex gap-1.5 xl:grid xl:grid-cols-8"
    >
      <Kpi accent="green" icon={Users} label="Sub-agents" value={subAgents} hint={subAgents ? 'in this crew' : 'single agent'} />
      <Kpi
        accent="indigo"
        icon={CheckCircle2}
        label="Complete"
        value={subAgents ? `${completed}/${subAgents}` : '—'}
        hint={isDone ? 'run finished' : 'crew steps'}
        tone={isDone ? 'done' : 'idle'}
        progress={subAgents ? Math.min(100, Math.round((completed / subAgents) * 100)) : 0}
      />
      <Kpi
        accent="orange"
        icon={Activity}
        label="Running"
        value={running}
        hint={activeRole || (isRunning ? 'orchestrating' : 'idle')}
        tone={isRunning ? 'live' : 'idle'}
      />
      <Kpi
        accent="blue"
        icon={Wrench}
        label="Tool running"
        value={activeTool || `— / ${toolCount}`}
        hint={`${activeTool ? `${activeTool}, ` : ''}${toolCount} ${toolCount === 1 ? 'tool' : 'tools'} assigned`}
        tone={activeTool ? 'live' : 'idle'}
      />
      <Kpi accent="purple" icon={Zap} label="Run tokens" value={runTokens.toLocaleString()} hint="last run" />
      <Kpi accent="blue" icon={Database} label="Total tokens" value={totalTokens.toLocaleString()} hint="all runs" />
      <Kpi accent="green" icon={ShieldCheck} label="Confidence" value={confidence} hint="current run" />
      <Kpi accent="red" icon={Clock} label="Elapsed" value={elapsed} hint="mission time" tone={isRunning ? 'live' : 'idle'} />
    </ScrollRow>
  );
}
