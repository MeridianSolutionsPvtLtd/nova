import React, { useEffect, useMemo, useState } from 'react';
import { Check, Shuffle, X } from 'lucide-react';
import {
  AVATAR_EVENT,
  CHARACTER_AVATARS,
  INITIAL_COLORS,
  initialsFor,
  loadAvatar,
  randomSeed,
  saveAvatar,
} from '../utils/avatars';

// ── Deterministic random numbers from a seed string ──────────────────
function rngFrom(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (let i = 0; i < String(seed).length; i++) {
    h = Math.imul(h ^ String(seed).charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const BODY = ['#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#60a5fa', '#fb7185', '#2dd4bf', '#f97316', '#a3e635', '#e879f9'];
const BACK = [['#1e1b4b', '#4338ca'], ['#082f49', '#0e7490'], ['#3b0764', '#a21caf'], ['#052e16', '#15803d'], ['#450a0a', '#b91c1c'], ['#1c1917', '#57534e'], ['#172554', '#7c3aed']];

/** A generated, slightly unhinged little creature. Same seed, same face. */
export function MutantFace({ seed, size = 32 }) {
  const f = useMemo(() => {
    const r = rngFrom(seed);
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    return {
      back: pick(BACK),
      body: pick(BODY),
      shape: Math.floor(r() * 4),
      eyes: Math.floor(r() * 5),
      eyeCount: pick([1, 2, 2, 2, 3]),
      mouth: Math.floor(r() * 5),
      extra: Math.floor(r() * 5),
      tilt: Math.round((r() - 0.5) * 16),
      cheeks: r() > 0.5,
    };
  }, [seed]);
  const eyeXs = f.eyeCount === 1 ? [32] : f.eyeCount === 2 ? [25, 39] : [22, 32, 42];

  const eye = (x, i) => {
    const y = 29;
    switch (f.eyes) {
      case 0: return <g key={i}><circle cx={x} cy={y} r="5" fill="#fff" /><circle cx={x + 1} cy={y + 1} r="2.4" fill="#111827" /></g>;
      case 1: return <path key={i} d={`M${x - 4} ${y} q4 4 8 0`} stroke="#111827" strokeWidth="2.2" fill="none" strokeLinecap="round" />;
      case 2: return <g key={i}><circle cx={x} cy={y} r="5.5" fill="#fff" stroke="#111827" strokeWidth="1.2" /><circle cx={x} cy={y} r="1.6" fill="#111827" /></g>;
      case 3: return <path key={i} d={`M${x} ${y - 5} l1.5 3.5 3.8 .3 -2.9 2.5 .9 3.7 -3.3 -2 -3.3 2 .9 -3.7 -2.9 -2.5 3.8 -.3z`} fill="#fde047" stroke="#111827" strokeWidth=".8" />;
      default: return <g key={i}><rect x={x - 4.5} y={y - 3.5} width="9" height="7" rx="2" fill="#111827" /><rect x={x - 2.5} y={y - 2} width="2.5" height="2" fill="#fff" /></g>;
    }
  };
  const mouth = () => {
    switch (f.mouth) {
      case 0: return <path d="M24 41 q8 8 16 0" stroke="#111827" strokeWidth="2.4" fill="none" strokeLinecap="round" />;
      case 1: return <ellipse cx="32" cy="43" rx="4" ry="5" fill="#111827" />;
      case 2: return <g><rect x="23" y="39" width="18" height="8" rx="3" fill="#111827" /><path d="M26 39v4M30 39v4M34 39v4M38 39v4" stroke="#fff" strokeWidth="1.6" /></g>;
      case 3: return <g><path d="M24 40 q8 7 16 0z" fill="#111827" /><ellipse cx="34" cy="45" rx="3" ry="3.5" fill="#f43f5e" /></g>;
      default: return <path d="M23 43 l3 -3 3 3 3 -3 3 3 3 -3 3 3" stroke="#111827" strokeWidth="2" fill="none" strokeLinejoin="round" />;
    }
  };
  const body = () => {
    const common = { fill: f.body, stroke: 'rgba(0,0,0,.25)', strokeWidth: 1 };
    switch (f.shape) {
      case 0: return <circle cx="32" cy="36" r="20" {...common} />;
      case 1: return <rect x="12" y="15" width="40" height="42" rx="13" {...common} />;
      case 2: return <path d="M32 13c13 0 22 9 21 22-1 14-9 22-21 22S10 49 11 35c1-13 8-22 21-22z" {...common} />;
      default: return <path d="M14 52 Q12 22 32 14 Q52 22 50 52 Q41 58 32 54 Q23 58 14 52z" {...common} />;
    }
  };
  const extra = () => {
    switch (f.extra) {
      case 0: return <g><path d="M32 16 V7" stroke="#111827" strokeWidth="2" /><circle cx="32" cy="6" r="3" fill="#fde047" /></g>;
      case 1: return <g fill={f.body} stroke="rgba(0,0,0,.25)"><path d="M18 22 l-4 -12 10 7z" /><path d="M46 22 l4 -12 -10 7z" /></g>;
      case 2: return <path d="M21 17 l4 -8 4 6 3 -8 3 8 4 -6 4 8z" fill="#facc15" stroke="#a16207" strokeWidth="1" />;
      case 3: return <g fill="rgba(0,0,0,.15)"><circle cx="20" cy="47" r="2.5" /><circle cx="44" cy="50" r="2" /><circle cx="46" cy="22" r="2" /></g>;
      default: return null;
    }
  };

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="block">
      <rect width="64" height="64" fill={f.back[0]} />
      <g transform={`rotate(${f.tilt} 32 36)`}>
        {extra()}
        {body()}
        {f.cheeks && <g fill="#f43f5e" opacity=".35"><circle cx="20" cy="39" r="3" /><circle cx="44" cy="39" r="3" /></g>}
        {eyeXs.map(eye)}
        {mouth()}
      </g>
    </svg>
  );
}

/** Renders the avatar a user picked (or their initials by default). */
export function AvatarFace({ avatar, name, size = 32 }) {
  const box = { width: size, height: size };
  if (avatar?.kind === 'character') {
    const c = CHARACTER_AVATARS.find((a) => a.id === avatar.id) || CHARACTER_AVATARS[0];
    return (
      <span
        className="flex items-center justify-center rounded-full overflow-hidden"
        style={{ ...box, background: c.bg[0], fontSize: size * 0.55, lineHeight: 1 }}
      >
        {c.emoji}
      </span>
    );
  }
  if (avatar?.kind === 'mutant') {
    return (
      <span className="block rounded-full overflow-hidden" style={box}>
        <MutantFace seed={avatar.seed} size={size} />
      </span>
    );
  }
  const colors = avatar?.colors || INITIAL_COLORS[0];
  return (
    <span
      className="flex items-center justify-center rounded-full font-bold text-white"
      style={{ ...box, background: colors[0], fontSize: Math.max(10, size * 0.36) }}
    >
      {initialsFor(name)}
    </span>
  );
}

/** Keeps every avatar on screen in sync with the user's saved choice. */
export function useUserAvatar(user) {
  const [avatar, setAvatar] = useState(() => loadAvatar(user));
  useEffect(() => {
    setAvatar(loadAvatar(user));
    const onChange = () => setAvatar(loadAvatar(user));
    window.addEventListener(AVATAR_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(AVATAR_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, [user?.email, user?.id]);
  return avatar;
}

const TABS = [
  { id: 'character', label: 'Characters' },
  { id: 'mutant', label: 'Mutants' },
  { id: 'initials', label: 'Initials' },
];

/** Modal for choosing an avatar. */
export function AvatarPicker({ user, name, onClose }) {
  const current = loadAvatar(user);
  const [draft, setDraft] = useState(current);
  const [tab, setTab] = useState(current.kind === 'initials' ? 'character' : current.kind);
  const [seeds, setSeeds] = useState(() => Array.from({ length: 12 }, randomSeed));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const handleSave = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await saveAvatar(user, draft);
      onClose();
    } catch {
      setSaveError('Saved on this device only. Could not reach the server, so try again later.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const same = (a) => JSON.stringify(a) === JSON.stringify(draft);
  const tile = (a, content, label) => (
    <button
      key={label}
      type="button"
      onClick={() => setDraft(a)}
      title={label}
      aria-label={label}
      aria-pressed={same(a)}
      className={`relative rounded-full p-1 transition-all cursor-pointer hover:scale-110 ${
        same(a) ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface scale-110' : ''
      }`}
    >
      {content}
      {same(a) && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-white">
          <Check size={10} strokeWidth={3} />
        </span>
      )}
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose your avatar"
        className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="rounded-full p-1 bg-primary shadow-lg">
              <AvatarFace avatar={draft} name={name} size={64} />
            </span>
            <div>
              <h2 className="text-lg font-bold text-text-primary">Choose your avatar</h2>
              <p className="text-xs text-text-secondary">Shown in the top bar and sidebar.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-text-muted hover:bg-surface-muted hover:text-text-primary cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 flex gap-1 rounded-xl border border-border bg-surface-subtle p-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.id ? 'bg-primary text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-4 min-h-[184px]">
          {tab === 'character' && (
            <div className="grid grid-cols-6 gap-2 justify-items-center">
              {CHARACTER_AVATARS.map((c) => tile({ kind: 'character', id: c.id }, <AvatarFace avatar={{ kind: 'character', id: c.id }} size={44} />, c.label))}
            </div>
          )}
          {tab === 'mutant' && (
            <>
              <div className="grid grid-cols-6 gap-2 justify-items-center">
                {seeds.map((s) => tile({ kind: 'mutant', seed: s }, <AvatarFace avatar={{ kind: 'mutant', seed: s }} size={44} />, `Mutant ${s}`))}
              </div>
              <button
                type="button"
                onClick={() => setSeeds(Array.from({ length: 12 }, randomSeed))}
                className="mx-auto mt-4 flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-secondary hover:border-primary/50 hover:text-text-primary cursor-pointer"
              >
                <Shuffle size={13} /> Shuffle mutants
              </button>
            </>
          )}
          {tab === 'initials' && (
            <div className="grid grid-cols-4 gap-3 justify-items-center">
              {INITIAL_COLORS.map((colors, i) => tile({ kind: 'initials', colors }, <AvatarFace avatar={{ kind: 'initials', colors }} name={name} size={52} />, `Initials colour ${i + 1}`))}
            </div>
          )}
        </div>

        {saveError && <p role="alert" className="mt-4 text-xs text-amber-500">{saveError}</p>}

        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-border py-2.5 text-sm font-semibold text-text-secondary hover:bg-surface-muted cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-white hover:bg-primary-hover cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save avatar'}
          </button>
        </div>
      </div>
    </div>
  );
}
