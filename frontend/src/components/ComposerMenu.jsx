import React, { useEffect, useRef, useState } from 'react';
import { Plus, Check } from 'lucide-react';

/**
 * The "+" button at the left of a message box. Opens a short menu of actions.
 * items: [{ label, icon, onClick, hint, disabled, checked, title, divider }]
 * Ctrl/Cmd+U runs the item marked `shortcut: true` (file upload).
 */
export default function ComposerMenu({ items }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        const upload = itemsRef.current.find((item) => item.shortcut);
        if (upload && !upload.disabled) {
          e.preventDefault();
          setOpen(false);
          upload.onClick();
        }
      }
    };
    const onPointer = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
          open ? 'bg-surface-muted text-text-primary' : 'text-text-secondary hover:bg-surface-muted hover:text-text-primary'
        }`}
        title="Add"
        aria-label="Add"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Plus size={20} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-30 mb-2 w-60 rounded-xl border border-border bg-surface p-1.5 shadow-lg animate-in fade-in slide-in-from-bottom-1 duration-150"
        >
          {items.map(({ label, icon: Icon, onClick, hint, disabled, checked, title, divider }) => (
            <React.Fragment key={label}>
              {divider && <div className="my-1 border-t border-border" role="separator" />}
              <button
                type="button"
                role="menuitem"
                disabled={disabled}
                title={title}
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-text-primary hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <Icon size={16} className="shrink-0 text-text-secondary" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {hint && <span className="text-[11px] text-text-muted">{hint}</span>}
                {checked && <Check size={15} className="shrink-0 text-primary" />}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
