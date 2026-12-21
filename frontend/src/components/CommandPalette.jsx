import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Bot, PlusCircle, Blocks, MessageSquare, Settings, BookOpen, Search, CornerDownLeft,
} from 'lucide-react';
import { useAgent } from '../context/AgentContext';

const PAGES = [
  { label: 'Overview', icon: LayoutDashboard, href: '/dashboard' },
  { label: 'My Agents', icon: Bot, href: '/catalog' },
  { label: 'Agent Builder', icon: PlusCircle, href: '/builder', keywords: 'new create deploy' },
  { label: 'Integrations', icon: Blocks, href: '/integrations', keywords: 'mcp connect tools' },
  { label: 'Chats', icon: MessageSquare, href: '/chats', keywords: 'conversation message' },
  { label: 'Settings', icon: Settings, href: '/settings', keywords: 'profile password security' },
  { label: 'Documentation', icon: BookOpen, href: '/documentation', keywords: 'help guide' },
];

function PaletteDialog({ onClose }) {
  const navigate = useNavigate();
  const { agents = [] } = useAgent() || {};
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  const results = useMemo(() => {
    const items = [
      ...PAGES.map((page) => ({ ...page, group: 'Page' })),
      ...agents.map((agent) => ({
        label: agent.name,
        keywords: `${agent.capability} chat agent`,
        href: `/chat/${agent.id}`,
        icon: Bot,
        group: 'Agent',
      })),
    ];
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const haystack = `${item.label} ${item.keywords || ''}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [agents, query]);

  // Return focus to whatever opened the palette
  useEffect(() => {
    const previous = document.activeElement;
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    document.getElementById(`palette-option-${index}`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const open = (item) => {
    if (!item) return;
    onClose();
    navigate(item.href);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      open(results[index]);
    } else if (e.key === 'Tab') {
      e.preventDefault(); // keep focus in the search field
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 pt-[14vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and jump to"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search size={16} className="text-accent shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search pages and agents…"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={results.length ? `palette-option-${index}` : undefined}
            className="w-full bg-transparent py-4 text-sm text-text-primary placeholder:text-text-muted outline-none"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-text-muted">Esc</kbd>
        </div>

        <ul id="palette-results" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {results.map((item, i) => (
            <li
              key={`${item.group}-${item.href}`}
              id={`palette-option-${i}`}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setIndex(i)}
              onClick={() => open(item)}
              className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
                i === index ? 'bg-primary-subtle text-text-primary' : 'text-text-secondary'
              }`}
            >
              <item.icon size={16} className={i === index ? 'text-accent' : 'text-text-muted'} />
              <span className="flex-1 truncate">{item.label}</span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted">{item.group}</span>
              <CornerDownLeft size={13} className={i === index ? 'text-text-muted' : 'invisible'} />
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-text-muted">No matches for “{query}”</li>
          )}
        </ul>
      </div>
    </div>
  );
}

export default function CommandPalette({ open, onClose }) {
  // Mounted only while open, so the query resets each time
  return open ? <PaletteDialog onClose={onClose} /> : null;
}
