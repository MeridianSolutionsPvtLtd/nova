
import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  Search,
  Trash2,
  ArrowRight,
  Bot,
  Loader2,
  Users,
  AlertCircle,
  Globe,
  MoreVertical,
  Plus,
  Check,
  X,
} from 'lucide-react';

import Button from '../components/Button';
import { useAgent } from '../context/AgentContext';
import {
  apiExportAgentExe,
  apiConnectAgentToTeams,
  apiDisconnectAgentFromTeams,
} from '../services/api';
import { Skeleton, SkeletonAgentCard } from '../components/skeleton';
import PublishAgentModal from '../components/PublishAgentModal';

// One brand colour for every agent card.
const BRAND_C1 = 'var(--color-primary)';
const BRAND_C2 = 'var(--color-accent)';

function TeamsMark({ size = 22 }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-md font-bold text-white shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.55, background: '#5b5fc7' }}
    >
      T
    </span>
  );
}

export default function AgentCatalog() {
  const navigate = useNavigate();
  const { agents, loading, deleteAgent, fetchAgents } = useAgent();

  const [search, setSearch] = useState('');
  const [selectedCapability, setSelectedCapability] = useState('All');
  const [agentToDelete, setAgentToDelete] = useState(null);
  const [publishingAgent, setPublishingAgent] = useState(null);
  const [activeMenuAgentId, setActiveMenuAgentId] = useState(null);
  const [sortBy, setSortBy] = useState('newest');

  const [exportingId, setExportingId] = useState(null);
  const [exportError, setExportError] = useState('');

  const [connectingId, setConnectingId] = useState(null);
  const [teamsError, setTeamsError] = useState('');
  const [teamsSuccess, setTeamsSuccess] = useState('');
  const [activeTeamsAgentId, setActiveTeamsAgentId] = useState(null);

  // Handle OAuth popup completion message
  useEffect(() => {
    const handleOAuthMessage = (event) => {
      if (event.data?.type === 'TEAMS_OAUTH_RESULT') {
        if (event.data.status === 'connected') {
          if (event.data.agentId) setActiveTeamsAgentId(event.data.agentId);
          if (typeof fetchAgents === 'function') fetchAgents();
          setTeamsSuccess('Successfully connected agent to Microsoft Teams!');
          setTeamsError('');
          setTimeout(() => setTeamsSuccess(''), 6000);
        } else if (event.data.status === 'error') {
          setTeamsError(event.data.message || 'Teams connection was cancelled or failed.');
        }
        setConnectingId(null);
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [fetchAgents]);

  // Handle OAuth redirect return via URL query parameters
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('teams_connected') === 'true') {
      const urlAgentId = params.get('agent_id');
      if (urlAgentId) setActiveTeamsAgentId(urlAgentId);
      if (typeof fetchAgents === 'function') fetchAgents();
      setTeamsSuccess('Successfully connected agent to Microsoft Teams!');
      setTeamsError('');
      setTimeout(() => setTeamsSuccess(''), 6000);
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('teams_error')) {
      setTeamsError(decodeURIComponent(params.get('teams_error')));
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [fetchAgents]);

  const isTeamsConnected = (agent) =>
    agent.teams_integration?.status === 'connected' ||
    activeTeamsAgentId === agent.id ||
    activeTeamsAgentId === agent.agent_id;

  // Connect an agent to Microsoft Teams.
  const handleConnectToTeams = async (agent) => {
    setTeamsError('');
    setTeamsSuccess('');
    setConnectingId(agent.id);

    try {
      let data;

      try {
        data = await apiConnectAgentToTeams(agent.id, false);
      } catch (err) {
        const detail = err.detail;
        const requiresConfirmation = err.status === 409;

        if (!requiresConfirmation) {
          console.error('TEAMS CONNECT ERROR:', err);
          throw err;
        }

        console.info('Teams identity already linked to another agent; requesting user confirmation.');

        const confirmed = window.confirm(
          typeof detail === 'object' && detail?.message
            ? detail.message
            : 'Another Nova agent is already connected to this Microsoft Teams identity. Do you want to replace it?'
        );

        if (!confirmed) {
          setConnectingId(null);
          return;
        }

        data = await apiConnectAgentToTeams(agent.id, true);
      }

      if (!data?.authorization_url) {
        throw new Error('Microsoft Teams authorization URL was not returned.');
      }

      // Try opening a centered popup window for smooth authentication
      const width = 600;
      const height = 700;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(
        data.authorization_url,
        'TeamsOAuth',
        `width=${width},height=${height},left=${left},top=${top},status=yes,toolbar=no,menubar=no`
      );

      // If popup was blocked by browser, fall back to navigating current tab
      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        window.location.href = data.authorization_url;
      }
    } catch (err) {
      console.error('TEAMS CONNECTION FAILED:', err);
      setTeamsError(
        err.message || 'Failed to connect to Microsoft Teams'
      );
      setConnectingId(null);
    }
  };

  const handleDisconnectTeams = async (agent) => {
    const confirmed = window.confirm(
      `Are you sure you want to disconnect "${agent.name}" from Microsoft Teams?`
    );
    if (!confirmed) return;

    setConnectingId(agent.id);
    setTeamsError('');
    setTeamsSuccess('');
    try {
      await apiDisconnectAgentFromTeams(agent.id);
      setActiveTeamsAgentId(null);
      if (typeof fetchAgents === 'function') await fetchAgents();
      setTeamsSuccess(`Disconnected "${agent.name}" from Microsoft Teams.`);
      setTimeout(() => setTeamsSuccess(''), 5000);
    } catch (err) {
      console.error('Failed to disconnect from Teams:', err);
      setTeamsError(err.message || 'Failed to disconnect from Microsoft Teams');
    } finally {
      setConnectingId(null);
    }
  };

  // Close the overflow menu when clicking outside or pressing Escape.
  useEffect(() => {
    const handleCloseMenu = () => setActiveMenuAgentId(null);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setActiveMenuAgentId(null);
      }
    };

    if (activeMenuAgentId) {
      window.addEventListener('click', handleCloseMenu);
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      window.removeEventListener('click', handleCloseMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeMenuAgentId]);

  // Export an agent as a portable executable.
  const handleExportExe = async (agent) => {
    setExportError('');
    setExportingId(`${agent.id}-exe`);

    try {
      await apiExportAgentExe(agent.id);
    } catch (err) {
      setExportError(err.message || 'Portable app build failed');
    } finally {
      setExportingId(null);
    }
  };

  const capabilities = [
    'All',
    ...Array.from(
      new Set(agents.map((a) => a.capability).filter(Boolean))
    ),
  ];

  const filtered = useMemo(() => {
    const matches = agents.filter((agent) => {
      const matchSearch =
        (agent.name || '').toLowerCase().includes(search.toLowerCase()) ||
        (agent.purpose || '').toLowerCase().includes(search.toLowerCase());

      const matchCap =
        selectedCapability === 'All' ||
        agent.capability === selectedCapability;

      return matchSearch && matchCap;
    });

    return matches.sort((a, b) =>
      sortBy === 'name'
        ? (a.name || '').localeCompare(b.name || '')
        : new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );
  }, [search, selectedCapability, sortBy, agents]);

  const formatDate = (isoString) => {
    if (!isoString) return 'Recently';

    const d = new Date(isoString);

    if (isNaN(d.getTime())) return 'Recently';

    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div className="min-h-screen">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 min-h-[calc(100vh-200px)]">
        {/* PAGE HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="eyebrow mb-3">
              {loading ? 'Loading registry' : `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'} in registry`}
            </p>
            <h1 className="text-3xl tracking-tight mb-1">My Agents</h1>
            <p className="text-sm text-text-secondary">
              Manage, configure, and launch your deployed autonomous agents.
            </p>
          </div>

          <Button onClick={() => navigate('/builder')} size="sm" className="self-start sm:self-auto">
            <Plus size={14} /> New Agent
          </Button>
        </div>

        {/* SEARCH, SORT AND FILTERS */}
        <div className="flex flex-col sm:flex-row gap-3 mb-3">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              placeholder="Search by agent name, capability, or purpose..."
              aria-label="Search agents"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-field !pl-10 !bg-surface"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort agents"
            className="input-field sm:!w-44 !bg-surface cursor-pointer"
          >
            <option value="newest">Newest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>

        {capabilities.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-8" role="group" aria-label="Filter by capability">
            {capabilities.map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => setSelectedCapability(cap)}
                aria-pressed={selectedCapability === cap}
                className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  selectedCapability === cap
                    ? 'border-primary bg-primary-subtle text-text-primary'
                    : 'border-border bg-surface text-text-secondary hover:border-primary/50 hover:text-text-primary'
                }`}
              >
                {cap === 'All' ? 'All' : cap}
              </button>
            ))}
          </div>
        )}

        {/* ERROR MESSAGES */}
        {exportError && (
          <div className="mb-6 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-red-600" />
            <span>{exportError}</span>
          </div>
        )}

        {teamsSuccess && (
          <div className="mb-6 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <Check size={16} className="shrink-0 text-emerald-600" />
              <span>{teamsSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setTeamsSuccess('')}
              className="text-emerald-500 hover:text-emerald-700 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {teamsError && (
          <div className="mb-6 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0 text-red-600" />
              <span>{teamsError}</span>
            </div>
            <button
              type="button"
              onClick={() => setTeamsError('')}
              className="text-red-500 hover:text-red-700 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* AGENTS GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {loading ? (
            <>
              <SkeletonAgentCard variant="catalog" />
              <SkeletonAgentCard variant="catalog" />
              <SkeletonAgentCard variant="catalog" />
            </>
          ) : filtered.length > 0 ? (
            filtered.map((agent) => {
              const roles = agent._blueprint?.crew_roles || [];
              const c1 = BRAND_C1;
              const c2 = BRAND_C2;
              const teamsOn = isTeamsConnected(agent);
              return (
                <article
                  key={agent.id}
                  className="gcard gcard-hover tone-indigo group relative flex flex-col h-full"
                >
                  <div className="relative flex flex-col flex-1 p-3.5 pb-3">

                  {/* AGENT HEADER */}
                  <div className="flex items-start gap-2.5 mb-2.5">
                    <div
                      aria-hidden="true"
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-display text-base font-bold text-white ring-1 ring-white/20"
                      style={{ background: c1 }}
                    >
                      {(agent.name || '?').charAt(0).toUpperCase()}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm leading-snug line-clamp-1 break-words" title={agent.name}>
                        {agent.name}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-text-secondary">
                          {agent.capability || 'General'}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted">
                          {formatDate(agent.createdAt)}
                        </span>
                      </div>
                    </div>

                    {/* THREE-DOT OPTIONS MENU */}
                    <div className="relative shrink-0 -mr-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuAgentId(activeMenuAgentId === agent.id ? null : agent.id);
                        }}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-muted transition-colors cursor-pointer"
                        title="More options"
                        aria-label={`Options for ${agent.name}`}
                        aria-expanded={activeMenuAgentId === agent.id}
                      >
                        <MoreVertical size={16} />
                      </button>

                      {activeMenuAgentId === agent.id && (
                        <div
                          className="absolute right-0 top-full mt-1 z-30 min-w-[190px] rounded-xl border border-border bg-surface-subtle py-1.5 shadow-lg animate-in fade-in zoom-in-95 duration-150"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMenuAgentId(null);
                              setPublishingAgent(agent);
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-surface-muted text-left cursor-pointer"
                          >
                            <Globe size={14} className="shrink-0 text-text-muted" />
                            Publish to website
                          </button>
                          <button
                            type="button"
                            disabled={connectingId === agent.id}
                            onClick={() => {
                              setActiveMenuAgentId(null);
                              handleConnectToTeams(agent);
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-surface-muted text-left cursor-pointer disabled:opacity-50"
                          >
                            <Users size={14} className="shrink-0 text-text-muted" />
                            {isTeamsConnected(agent) ? 'Reconnect Teams' : 'Connect to Teams'}
                          </button>
                          <div className="my-1 border-t border-border" />
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMenuAgentId(null);
                              setAgentToDelete(agent);
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 text-left cursor-pointer"
                          >
                            <Trash2 size={14} className="shrink-0" />
                            Delete Agent
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* AGENT DESCRIPTION */}
                  <p className="text-xs text-text-secondary leading-snug mb-2.5 line-clamp-2">
                    {agent.purpose || 'Autonomous task orchestration assistant.'}
                  </p>

                  {/* CREW */}
                  <dl className="mb-1 flex items-end gap-5" title={roles.map((r) => r.role).join(', ') || 'Single agent'}>
                    <div className="tone-green">
                      <dt className="gcard-label !text-[9.5px]">Crew</dt>
                      <dd className="gcard-value !text-[18px]">{roles.length || 1}</dd>
                    </div>
                    <div className="tone-blue">
                      <dt className="gcard-label !text-[9.5px]">Tools</dt>
                      <dd className="gcard-value !text-[18px]">{(agent._blueprint?.tools || []).length}</dd>
                    </div>
                    <div className="tone-orange">
                      <dt className="gcard-label !text-[9.5px]">Channels</dt>
                      <dd className="gcard-value !text-[18px]">{1 + (teamsOn ? 1 : 0)}</dd>
                    </div>
                  </dl>

                  </div>

                  {/* FOOTER: Teams chip on the left, actions on the right */}
                  <div className="relative flex items-center gap-2 border-t border-[var(--glass-edge)] px-3.5 py-2">
                    {connectingId === agent.id ? (
                      <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                        <Loader2 size={12} className="animate-spin" /> Connecting…
                      </span>
                    ) : teamsOn ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 py-1 pl-1 pr-1 text-[11px] font-medium text-emerald-500">
                        <TeamsMark size={18} />
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                        In Teams
                        <button
                          type="button"
                          onClick={() => handleDisconnectTeams(agent)}
                          className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full text-text-muted hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                          title="Disconnect from Microsoft Teams"
                          aria-label={`Disconnect ${agent.name} from Microsoft Teams`}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleConnectToTeams(agent)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border py-1 pl-1 pr-2.5 text-[11px] font-medium text-text-secondary transition-colors hover:border-[#5b5fc7] hover:text-text-primary cursor-pointer"
                        title="Connect this agent to Microsoft Teams"
                      >
                        <TeamsMark size={18} />
                        Add to Teams
                      </button>
                    )}

                    <div className="ml-auto flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPublishingAgent(agent)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary transition-colors hover:border-primary/50 hover:text-primary cursor-pointer"
                        title="Publish to websites"
                        aria-label={`Publish ${agent.name} to websites`}
                      >
                        <Globe size={14} />
                      </button>
                      <Button size="sm" onClick={() => navigate(`/chat/${agent.id}`)} title="Open workspace">
                        Open
                        <ArrowRight size={13} />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })
          ) : null}
        </div>

        {/* EMPTY STATE */}
        {!loading && filtered.length === 0 && (
          <div className="text-center py-16 px-6 bg-surface border border-border rounded-2xl max-w-lg mx-auto shadow-xs">
            <div className="w-12 h-12 bg-surface-subtle border border-border rounded-xl flex items-center justify-center mx-auto mb-3 text-text-muted">
              <Bot size={22} />
            </div>

            <h3 className="text-base font-semibold text-text-primary mb-1">
              {search || selectedCapability !== 'All'
                ? 'No matching agents'
                : 'No agents deployed'}
            </h3>

            <p className="text-xs text-text-secondary mb-5 max-w-xs mx-auto">
              {search || selectedCapability !== 'All'
                ? 'Try adjusting your search criteria or clearing capability filters.'
                : 'Deploy your first autonomous agent to orchestrate multi-step tasks.'}
            </p>

            {search || selectedCapability !== 'All' ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setSelectedCapability('All');
                }}
                className="rounded-xl px-4 py-2 text-xs font-medium"
              >
                Clear Filters
              </Button>
            ) : (
              <Button
                onClick={() => navigate('/builder')}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
              >
                + Deploy New Agent
              </Button>
            )}
          </div>
        )}
      </div>

      {/* DELETE CONFIRMATION MODAL */}
      {agentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-surface rounded-2xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-border animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-xl flex items-center justify-center mx-auto mb-4 border border-red-100">
              <Trash2 size={22} />
            </div>

            <h2 className="text-lg font-bold text-text-primary text-center mb-2 tracking-tight">
              Decommission Agent?
            </h2>

            <p className="text-xs sm:text-sm text-text-secondary text-center mb-6 leading-relaxed">
              Are you sure you want to delete{' '}
              <span className="text-text-primary font-semibold">
                "{agentToDelete.name}"
              </span>
              ? This action cannot be undone and will permanently remove this
              agent from your active registry.
            </p>

            <div className="flex gap-3">
              <Button
                variant="secondary"
                onClick={() => setAgentToDelete(null)}
                className="flex-1 rounded-xl py-2 font-medium text-xs justify-center"
              >
                Cancel
              </Button>

              <Button
                variant="danger"
                onClick={() => {
                  deleteAgent(agentToDelete.id);
                  setAgentToDelete(null);
                }}
                className="flex-1 rounded-xl py-2 font-medium text-xs justify-center"
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PUBLISH AGENT MODAL */}
      <PublishAgentModal
        isOpen={Boolean(publishingAgent)}
        onClose={() => setPublishingAgent(null)}
        agent={publishingAgent}
      />
    </div>
  );
}
