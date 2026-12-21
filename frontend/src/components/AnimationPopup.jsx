import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, Loader2 } from 'lucide-react';

const BUILD_MS = 8000;
const HOLD_MS = 3200;

const STAGES = [
  { at: 0, title: 'Compiling your agent', detail: 'Drawing system architecture' },
  { at: 20, title: 'Wiring the pipeline', detail: 'Connecting nodes and data flows' },
  { at: 42, title: 'Injecting business logic', detail: 'Rules, conditions and triggers' },
  { at: 62, title: 'Powering subsystems', detail: 'Bringing every module online' },
  { at: 82, title: 'Final synchronization', detail: 'Handshaking with Meridian cloud' },
];

const CENTER = 200;
const ORBIT = 148;

// Six modules spaced evenly around the core, each joining at its own point in the build
const MODULES = ['Input', 'Language', 'Memory', 'Logic', 'Tools', 'Output'].map((label, i) => {
  const angle = ((i * 60 - 90) * Math.PI) / 180;
  return {
    label,
    x: CENTER + ORBIT * Math.cos(angle),
    y: CENTER + ORBIT * Math.sin(angle),
    at: 6 + i * 12,
  };
});

const STAR = 'M0-34C4-10 10-4 34 0C10 4 4 10 0 34C-4 10-10 4-34 0C-10-4-4-10 0-34Z';
const RING_RADIUS = 62;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const CSS = `
  .nova-build .spin { transform-origin: 200px 200px; animation: nova-spin 28s linear infinite; }
  .nova-build .spin-back { transform-origin: 200px 200px; animation: nova-spin 18s linear infinite reverse; }
  .nova-build .breathe { animation: nova-breathe 2.6s ease-in-out infinite; }
  .nova-build .wave { animation: nova-wave 1.6s ease-out both; }
  .nova-build .rise { animation: nova-rise 0.5s ease-out both; }
  @keyframes nova-spin { to { transform: rotate(360deg); } }
  @keyframes nova-breathe { 50% { transform: scale(1.12); } }
  @keyframes nova-wave { from { r: 40px; opacity: 0.9; } to { r: 195px; opacity: 0; } }
  @keyframes nova-rise { from { opacity: 0; transform: translateY(6px); } }
`;

function Visual({ progress, done }) {
  return (
    <svg viewBox="0 0 400 400" className="mx-auto block w-full max-w-[380px]" aria-hidden="true">

      <circle cx={CENTER} cy={CENTER} r="150" fill="url(#nova-glow)" opacity={0.25 + progress / 160} />

      <circle className="spin" cx={CENTER} cy={CENTER} r={ORBIT} fill="none" stroke="var(--color-border)" strokeDasharray="2 8" />
      <circle className="spin-back" cx={CENTER} cy={CENTER} r="104" fill="none" stroke="var(--color-border)" strokeDasharray="40 14 4 14" />

      {/* Links draw outward from the core, then carry data */}
      {MODULES.map((m) => {
        const draw = Math.min(1, Math.max(0, (progress - m.at) / 10));
        const path = `M${CENTER} ${CENTER}L${m.x} ${m.y}`;
        return (
          <g key={m.label}>
            <path
              d={path}
              stroke="#7c5cff"
              strokeOpacity="0.5"
              strokeWidth="1"
              pathLength="1"
              strokeDasharray="1"
              strokeDashoffset={1 - draw}
              fill="none"
              // A straight line has a zero-sized bounding box on one axis, so give it a solid fallback
              style={Math.abs(m.x - CENTER) < 1 ? { stroke: '#7c7ff8' } : undefined}
            />
            {draw === 1 && (
              <circle r="2.5" fill="#22d3ee">
                <animateMotion dur="1.8s" repeatCount="indefinite" path={path} begin={`${m.at / 60}s`} />
              </circle>
            )}
          </g>
        );
      })}

      {/* Core with progress ring */}
      <circle cx={CENTER} cy={CENTER} r={RING_RADIUS} fill="var(--color-surface)" stroke="var(--color-border)" strokeWidth="3" />
      <circle
        cx={CENTER}
        cy={CENTER}
        r={RING_RADIUS}
        fill="none"
        stroke="#7c5cff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={RING_LENGTH}
        strokeDashoffset={RING_LENGTH * (1 - progress / 100)}
        transform={`rotate(-90 ${CENTER} ${CENTER})`}
      />
      <g transform={`translate(${CENTER} ${CENTER}) scale(${0.7 + progress / 330})`}>
        <path className="breathe" d={STAR} fill="#7c5cff" />
        <circle r="6" fill="#fff" />
      </g>

      {MODULES.map((m) => {
        const on = progress >= m.at + 10;
        const visible = progress >= m.at;
        return (
          <g key={m.label} opacity={visible ? 1 : 0.18} style={{ transition: 'opacity 0.5s' }}>
            <rect
              x={m.x - 39}
              y={m.y - 15}
              width="78"
              height="30"
              rx="15"
              fill="var(--color-surface)"
              stroke={on ? '#22d3ee' : 'var(--color-border)'}
              strokeOpacity={on ? 0.8 : 1}
            />
            <circle cx={m.x - 26} cy={m.y} r="3" fill={on ? '#22d3ee' : 'var(--color-text-muted)'} />
            <text x={m.x + 6} y={m.y + 3.5} textAnchor="middle" fontSize="10" fill={on ? 'var(--color-text-primary)' : 'var(--color-text-muted)'} fontFamily="var(--font-mono)">
              {m.label}
            </text>
          </g>
        );
      })}

      {done && [0, 0.25, 0.5].map((delay) => (
        <circle
          key={delay}
          className="wave"
          style={{ animationDelay: `${delay}s` }}
          cx={CENTER}
          cy={CENTER}
          r="40"
          fill="none"
          stroke="#7c5cff"
          strokeWidth="1.5"
          opacity="0"
        />
      ))}
    </svg>
  );
}

export default function AnimationPopup({ onComplete, agentName }) {
  const [progress, setProgress] = useState(0);
  const done = progress >= 100;

  // Keep the latest callback without restarting the timeline when the parent re-renders
  const completeRef = useRef(onComplete);
  const finishedRef = useRef(false);
  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);

  const finish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    completeRef.current?.();
  };

  useEffect(() => {
    const start = performance.now();
    // An interval keeps the timeline moving even if the tab is in the background
    const timer = setInterval(() => {
      const next = Math.min(100, ((performance.now() - start) / BUILD_MS) * 100);
      setProgress(next);
      if (next >= 100) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!done) return undefined;
    const timer = setTimeout(finish, HOLD_MS);
    return () => clearTimeout(timer);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = STAGES.reduce((index, stage, i) => (progress >= stage.at ? i : index), 0);

  return createPortal(
    <div className="nova-build fixed inset-0 z-[100] overflow-y-auto bg-black/80 backdrop-blur-md">
      <style>{CSS}</style>
      <div className="flex min-h-full items-center justify-center p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nova-build-title"
          className="aurora relative w-full max-w-4xl overflow-hidden rounded-3xl border border-border shadow-2xl animate-in zoom-in-95 duration-300"
        >
          <span className="absolute inset-x-16 top-0 h-px bg-accent/60" />

          <div className="grid items-center gap-6 p-6 sm:p-10 md:grid-cols-2">
            <Visual progress={progress} done={done} />

            <div>
              <p className="eyebrow mb-3">{done ? 'Deployment complete' : 'Deploying agent'}</p>
              <h2 id="nova-build-title" className="mb-1 text-2xl tracking-tight sm:text-3xl break-words">
                {done ? 'Agent Deployed' : agentName || 'Your new agent'}
              </h2>
              <p className="mb-7 text-sm text-text-secondary" aria-live="polite">
                {done
                  ? `${agentName || 'Your Meridian – Nova agent'} is live and operational.`
                  : STAGES[current].title}
              </p>

              <ol className="mb-7 space-y-1">
                {STAGES.map((stage, i) => {
                  const complete = done || i < current;
                  const active = !done && i === current;
                  return (
                    <li
                      key={stage.title}
                      className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors duration-300 ${
                        active ? 'border-primary/40 bg-primary-light' : 'border-transparent'
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          complete ? 'border-accent text-accent' : active ? 'border-primary text-primary' : 'border-border text-transparent'
                        }`}
                      >
                        {active ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-sm ${complete || active ? 'text-text-primary' : 'text-text-muted'}`}>
                          {stage.title}
                        </span>
                        {active && <span className="rise block text-xs text-text-muted">{stage.detail}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>

              <div className="flex items-center gap-3">
                <div
                  role="progressbar"
                  aria-label="Deployment progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-surface-muted"
                >
                  <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                </div>
                <span className="w-10 text-right font-mono text-xs tabular-nums text-text-secondary">
                  {Math.round(progress)}%
                </span>
              </div>

              <div className="mt-6 flex h-10 items-center justify-end">
                <button
                  type="button"
                  autoFocus
                  onClick={finish}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    done
                      ? 'bg-primary text-white hover:bg-primary-hover'
                      : 'text-text-muted hover:bg-surface-muted hover:text-text-primary'
                  }`}
                >
                  {done ? 'View my agents' : 'Skip animation'}
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
