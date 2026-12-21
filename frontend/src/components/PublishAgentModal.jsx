import React, { useState, useEffect, useMemo } from 'react';
import {
  X, Globe, Copy, Check, ExternalLink,
  Eye, Monitor, Moon, Sun, Key, RefreshCw,
  Power, ShieldCheck, CheckCircle2, AlertCircle, Trash2
} from 'lucide-react';
import Button from './Button';
import {
  PUBLISHING_CHANNELS,
  WIDGET_MODES,
  WIDGET_THEMES,
  WIDGET_POSITIONS,
  DEFAULT_PRESET_COLORS,
  DEFAULT_PUBLISH_SETTINGS,
  normalizePublishSettings,
  generateEmbedSnippets,
  apiGetAgentPublication,
  apiCreateAgentPublication,
  apiUpdateAgentPublication,
  apiRotatePublicationToken,
  apiRevokeAgentPublication,
  getStoredPublishSettings,
} from '../services/publishing.service';

export default function PublishAgentModal({
  isOpen,
  onClose,
  agent,
}) {
  if (!isOpen || !agent) return null;

  const agentId = agent.id || agent.agent_id || agent._id;

  // Publication state from backend
  const [publication, setPublication] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);

  // Settings state
  const [settings, setSettings] = useState(() => getStoredPublishSettings(agentId, agent));
  const [allowedOriginsText, setAllowedOriginsText] = useState('');

  // One-time plaintext token in memory ONLY (never persisted to storage)
  const [oneTimeToken, setOneTimeToken] = useState(null);
  const [copiedSnippet, setCopiedSnippet] = useState(null);
  const [activeCodeTab, setActiveCodeTab] = useState('script'); // 'script' | 'iframe'
  const [activeConfigTab, setActiveConfigTab] = useState('appearance'); // 'appearance' | 'security'
  const [previewOpen, setPreviewOpen] = useState(true);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Load publication from backend on mount or agent change
  useEffect(() => {
    let mounted = true;
    async function loadPublication() {
      setIsLoading(true);
      setErrorMessage(null);
      setOneTimeToken(null);
      setConfirmRotate(false);
      setConfirmRevoke(false);

      try {
        const pub = await apiGetAgentPublication(agentId);
        if (!mounted) return;

        if (pub) {
          setPublication(pub);
          const loadedSettings = normalizePublishSettings({
            widgetMode: pub.widget_mode,
            theme: pub.theme,
            primaryColor: pub.primary_color,
            agentTitle: pub.agent_title,
            greetingMessage: pub.greeting_message,
            placeholderText: pub.placeholder_text,
            widgetPosition: pub.widget_position,
            allowedOrigins: pub.allowed_origins || [],
            rateLimits: pub.rate_limits || DEFAULT_PUBLISH_SETTINGS.rateLimits,
            showPoweredBy: pub.show_powered_by !== false,
          }, agent);
          setSettings(loadedSettings);
          setAllowedOriginsText((pub.allowed_origins || []).join('\n'));
        } else {
          // Not published yet; use draft settings
          setPublication(null);
          const draft = getStoredPublishSettings(agentId, agent);
          setSettings(draft);
          setAllowedOriginsText(Array.isArray(draft.allowedOrigins) ? draft.allowedOrigins.join('\n') : (draft.allowedOrigins || ''));
        }
      } catch (err) {
        if (!mounted) return;
        setErrorMessage(err.message || 'Failed to check publication status');
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    loadPublication();
    return () => {
      mounted = false;
    };
  }, [agentId, agent]);

  // Derived status
  const pubStatus = publication?.status || 'unpublished';
  const isMaskedToken = publication?.token_masked;

  // Embed snippets for the active settings
  const snippets = useMemo(() => {
    const tokenForSnippet = oneTimeToken || publication?.publish_token || publication?.token_masked || '[YOUR_PUBLICATION_TOKEN]';
    return generateEmbedSnippets({
      publishToken: tokenForSnippet,
      settings,
      baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
      isLive: Boolean(publication && pubStatus === 'active'),
    });
  }, [oneTimeToken, publication, settings, pubStatus]);

  const handleCopy = async (type, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippet(type);
      setTimeout(() => setCopiedSnippet(null), 2500);
    } catch (err) {
      console.warn('Copy failed:', err);
    }
  };

  const updateSetting = (key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  // Publish / Create Handler (Website)
  const handlePublishAgent = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const originsList = allowedOriginsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const result = await apiCreateAgentPublication(agentId, {
        ...settings,
        allowedOrigins: originsList,
      });

      setPublication(result);
      if (result.publish_token) {
        setOneTimeToken(result.publish_token);
      }
      setStatusMessage('Agent published successfully! Please copy your publication token now.');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to publish agent');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Update Settings Handler (Website)
  const handleUpdateSettings = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const originsList = allowedOriginsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const result = await apiUpdateAgentPublication(agentId, {
        ...settings,
        allowedOrigins: originsList,
      });

      setPublication(result);
      setStatusMessage('Settings updated successfully.');
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to update settings');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle Disabled / Active Status (Website)
  const handleToggleStatus = async () => {
    if (!publication) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    const newStatus = publication.status === 'active' ? 'disabled' : 'active';

    try {
      const result = await apiUpdateAgentPublication(agentId, { status: newStatus });
      setPublication(result);
      setStatusMessage(`Publication ${newStatus === 'active' ? 'resumed' : 'temporarily paused'}.`);
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to change status');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Rotate Token Handler (Website)
  const handleRotateToken = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setConfirmRotate(false);

    try {
      const result = await apiRotatePublicationToken(agentId);
      setPublication((prev) => ({
        ...prev,
        status: result.status,
        token_masked: result.token_masked,
        rotated_at: result.rotated_at,
      }));
      setOneTimeToken(result.new_publish_token);
      setStatusMessage('Publication token rotated. The previous token and all active sessions have been invalidated.');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to rotate token');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Revoke Handler (Website)
  const handleRevokePublication = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setConfirmRevoke(false);

    try {
      const result = await apiRevokeAgentPublication(agentId);
      setPublication(result);
      setOneTimeToken(null);
      setStatusMessage('Publication revoked. Public access to this agent has been terminated.');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to revoke publication');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-surface border border-border rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-left"
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-modal-title"
      >
        {/* ─── MODAL HEADER ────────────────────────────────────────── */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-surface-subtle/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl border bg-primary-light border-primary/20 text-primary flex items-center justify-center shadow-xs">
              <Globe size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="publish-modal-title" className="text-base font-bold text-text-primary">
                  Website Publishing
                </h2>
                {isLoading ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-slate-100 text-slate-600 animate-pulse">
                    Checking…
                  </span>
                ) : pubStatus === 'active' ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Live & Active
                  </span>
                ) : pubStatus === 'disabled' ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                    Paused / Disabled
                  </span>
                ) : pubStatus === 'revoked' ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                    Revoked
                  </span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                    Draft / Unpublished
                  </span>
                )}
              </div>
              <p className="text-xs text-text-secondary truncate max-w-md">
                Deploy <strong className="text-text-primary">{agent.name}</strong> as an isolated public website chat widget.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-surface-subtle rounded-xl transition-colors cursor-pointer"
            title="Close dialog"
          >
            <X size={18} />
          </button>
        </div>

        {/* ─── ONE-TIME TOKEN DISCLOSURE BANNER ────────────────────── */}
        {oneTimeToken && (
          <div className="bg-emerald-50 border-b border-emerald-200 p-4 sm:p-5 text-xs text-emerald-950 shrink-0">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Key size={18} />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div>
                  <h4 className="font-bold text-sm text-emerald-900 flex items-center gap-1.5">
                    <span>One-Time Publication Token Disclosure</span>
                    <span className="bg-emerald-200/80 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                      Action Required
                    </span>
                  </h4>
                  <p className="text-emerald-800 text-xs mt-0.5 leading-relaxed">
                    Copy and store this token securely now. For your security, this plaintext token <strong>cannot be retrieved or viewed again</strong> once this dialog is closed.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-surface border border-emerald-300 rounded-lg px-3 py-2 font-mono text-xs text-slate-900 select-all break-all shadow-xs">
                    {oneTimeToken}
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleCopy('onetime-token', oneTimeToken)}
                    className="shrink-0 bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white font-bold"
                  >
                    {copiedSnippet === 'onetime-token' ? (
                      <>
                        <Check size={14} /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy size={14} /> Copy Token
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── STATUS / ERROR ALERTS ──────────────────────────────── */}
        {errorMessage && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-2.5 flex items-center justify-between text-xs text-rose-800 shrink-0">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-rose-600 hover:text-rose-900 text-xs font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {statusMessage && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 flex items-center gap-2 text-xs text-emerald-800 shrink-0">
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* ─── MODAL BODY: TWO COLUMNS (CONFIG & PREVIEW) ─────────── */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border">
          {/* ─── LEFT: CONFIGURATION FORM (7 cols) ────────────────── */}
          <div className="lg:col-span-7 p-6 space-y-6">
            {/* 1. DISTRIBUTION CHANNEL SELECTOR */}
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2 block">
                Distribution Channel
              </label>
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  data-testid="channel-website-btn"
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-primary bg-primary/5 ring-1 ring-primary/20 text-primary text-left cursor-default transition-all"
                >
                  <Globe size={18} className="text-primary" />
                  <div>
                    <div className="text-xs font-bold text-text-primary">External Website</div>
                    <div className="text-[10px] text-text-muted">Header-authenticated widget loader</div>
                  </div>
                </button>
              </div>
            </div>

            {/* SUB-TABS: APPEARANCE vs SECURITY & GOVERNANCE */}
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveConfigTab('appearance')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    activeConfigTab === 'appearance'
                      ? 'bg-primary-light text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  Appearance & Widget
                </button>
                <button
                  type="button"
                  onClick={() => setActiveConfigTab('security')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    activeConfigTab === 'security'
                      ? 'bg-primary-light text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  Security & Origins
                </button>
              </div>

              {publication && isMaskedToken && (
                <div className="text-[11px] text-text-muted flex items-center gap-1 font-mono">
                  <span>Token:</span>
                  <span className="font-semibold text-text-secondary">{publication.token_masked}</span>
                </div>
              )}
            </div>

            {activeConfigTab === 'appearance' ? (
              <>
                {/* WIDGET MODE & POSITION */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2 block">
                    Widget Layout Mode
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => updateSetting('widgetMode', WIDGET_MODES.FLOATING)}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        settings.widgetMode === WIDGET_MODES.FLOATING
                          ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                          : 'border-border bg-surface hover:border-border-focus'
                      }`}
                    >
                      <div className="text-xs font-bold text-text-primary mb-0.5">Floating Launcher</div>
                      <div className="text-[11px] text-text-secondary">Expandable chat bubble pinned to corner</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateSetting('widgetMode', WIDGET_MODES.EMBEDDED)}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        settings.widgetMode === WIDGET_MODES.EMBEDDED
                          ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                          : 'border-border bg-surface hover:border-border-focus'
                      }`}
                    >
                      <div className="text-xs font-bold text-text-primary mb-0.5">Embedded Panel</div>
                      <div className="text-[11px] text-text-secondary">Inline chat card placed directly on page</div>
                    </button>
                  </div>
                </div>

                {/* WIDGET POSITION (IF FLOATING) */}
                {settings.widgetMode === WIDGET_MODES.FLOATING && (
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2 block">
                      Screen Position
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => updateSetting('widgetPosition', WIDGET_POSITIONS.BOTTOM_RIGHT)}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-all ${
                          settings.widgetPosition === WIDGET_POSITIONS.BOTTOM_RIGHT
                            ? 'border-primary bg-primary/10 text-primary font-bold'
                            : 'border-border bg-surface text-text-secondary hover:border-border-focus'
                        }`}
                      >
                        Bottom Right (Standard)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSetting('widgetPosition', WIDGET_POSITIONS.BOTTOM_LEFT)}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-all ${
                          settings.widgetPosition === WIDGET_POSITIONS.BOTTOM_LEFT
                            ? 'border-primary bg-primary/10 text-primary font-bold'
                            : 'border-border bg-surface text-text-secondary hover:border-border-focus'
                        }`}
                      >
                        Bottom Left
                      </button>
                    </div>
                  </div>
                )}

                {/* THEME & PRIMARY COLOR */}
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2 block">
                      Appearance Theme
                    </label>
                    <div className="grid grid-cols-3 gap-2.5">
                      {[
                        { id: WIDGET_THEMES.LIGHT, label: 'Light', Icon: Sun },
                        { id: WIDGET_THEMES.DARK, label: 'Dark', Icon: Moon },
                        { id: WIDGET_THEMES.SYSTEM, label: 'System', Icon: Monitor },
                      ].map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateSetting('theme', id)}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs cursor-pointer transition-all ${
                            settings.theme === id
                              ? 'border-primary bg-primary/10 text-primary font-bold'
                              : 'border-border bg-surface text-text-secondary hover:border-border-focus'
                          }`}
                        >
                          <Icon size={14} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2 block">
                      Brand Primary Color
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {DEFAULT_PRESET_COLORS.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => updateSetting('primaryColor', c.value)}
                          className={`w-7 h-7 rounded-full transition-transform cursor-pointer border-2 ${
                            settings.primaryColor.toLowerCase() === c.value.toLowerCase()
                              ? 'scale-110 border-slate-900 shadow-xs'
                              : 'border-transparent hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.value }}
                          title={c.name}
                        />
                      ))}
                      <div className="flex items-center gap-1 ml-2 border border-border rounded-lg px-2 py-1 bg-surface-subtle">
                        <span className="text-xs text-text-muted">#</span>
                        <input
                          type="text"
                          maxLength={6}
                          value={settings.primaryColor.replace('#', '')}
                          onChange={(e) => updateSetting('primaryColor', `#${e.target.value}`)}
                          className="w-16 bg-transparent text-xs font-mono outline-none uppercase text-text-primary"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* TITLES & GREETINGS */}
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-1 block">
                      Agent Public Title
                    </label>
                    <input
                      type="text"
                      value={settings.agentTitle}
                      onChange={(e) => updateSetting('agentTitle', e.target.value)}
                      placeholder={agent.name}
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted mb-1 block">
                      Greeting Message
                    </label>
                    <textarea
                      rows={2}
                      value={settings.greetingMessage}
                      onChange={(e) => updateSetting('greetingMessage', e.target.value)}
                      placeholder="Hello! How can I assist you today?"
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-medium text-text-primary">Show "Powered by Meridian Nova"</span>
                    <input
                      type="checkbox"
                      checked={settings.showPoweredBy !== false}
                      onChange={(e) => updateSetting('showPoweredBy', e.target.checked)}
                      className="rounded text-primary focus:ring-primary"
                    />
                  </div>
                </div>
              </>
            ) : (
              /* SECURITY & GOVERNANCE TAB */
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                      Allowed Web Origins (CORS Policy)
                    </label>
                    <span className="text-[10px] text-text-muted">One per line</span>
                  </div>
                  <textarea
                    rows={4}
                    value={allowedOriginsText}
                    onChange={(e) => setAllowedOriginsText(e.target.value)}
                    placeholder="https://example.com&#10;https://portal.mycompany.org"
                    className="w-full px-3 py-2 font-mono text-xs border border-border rounded-lg outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                  <p className="text-[10px] text-text-muted mt-1 leading-relaxed">
                    Leave blank to permit any embedding origin, or list exact origins (<code>https://domain.com</code>). Wildcards are rejected by backend security policy.
                  </p>
                </div>

                <div className="p-3 bg-surface-subtle border border-border rounded-xl space-y-2">
                  <h4 className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-primary" />
                    <span>Enforced Public Execution Isolation</span>
                  </h4>
                  <ul className="text-[11px] text-text-secondary space-y-1 list-disc pl-4">
                    <li>Public visitors have zero access to private owner files or credentials.</li>
                    <li>Tool execution and MCP integrations are disabled by default.</li>
                    <li>Strict per-session (15 req/min) and daily quotas (2,000 turns) are enforced.</li>
                  </ul>
                </div>

                {/* DANGER ZONE (ROTATE / REVOKE) */}
                {publication && pubStatus !== 'revoked' && (
                  <div className="pt-4 border-t border-rose-100 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700">
                      Token Lifecycle & Revocation
                    </h4>

                    {confirmRotate ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                        <p className="font-semibold">Are you sure you want to rotate the publication token?</p>
                        <p className="text-[11px]">
                          This will immediately invalidate the current token and disconnect all active visitor sessions. You will receive a new one-time token.
                        </p>
                        <div className="flex gap-2 pt-1">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={handleRotateToken}
                            disabled={isSubmitting}
                            className="text-xs bg-amber-600 hover:bg-amber-700 border-amber-600"
                          >
                            Confirm Rotate
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setConfirmRotate(false)}
                            className="text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : confirmRevoke ? (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2">
                        <p className="font-semibold">Are you sure you want to revoke this publication?</p>
                        <p className="text-[11px]">
                          This permanently stops all public access to this agent. Existing widgets will return HTTP 410 Gone.
                        </p>
                        <div className="flex gap-2 pt-1">
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={handleRevokePublication}
                            disabled={isSubmitting}
                            className="text-xs"
                          >
                            Confirm Revoke
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setConfirmRevoke(false)}
                            className="text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setConfirmRotate(true)}
                          disabled={isSubmitting}
                          className="text-xs"
                        >
                          <RefreshCw size={12} /> Rotate Token
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleToggleStatus}
                          disabled={isSubmitting}
                          className="text-xs"
                        >
                          <Power size={12} /> {publication.status === 'active' ? 'Disable Agent' : 'Enable Agent'}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setConfirmRevoke(true)}
                          disabled={isSubmitting}
                          className="text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                        >
                          <Trash2 size={12} /> Revoke
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* EMBED CODE PREVIEW & COPY */}
            <div className="pt-2 border-t border-border">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Embed Code Snippets
                </label>
                <div className="flex items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setActiveCodeTab('script')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      activeCodeTab === 'script' ? 'bg-primary-light text-primary' : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    Script Loader (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCodeTab('iframe')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      activeCodeTab === 'iframe' ? 'bg-primary-light text-primary' : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    iFrame
                  </button>
                </div>
              </div>

              <div className="relative ink bg-slate-900 rounded-xl p-3 font-mono text-[11px] text-slate-200 overflow-x-auto border border-slate-800">
                <pre className="whitespace-pre-wrap leading-relaxed">
                  {activeCodeTab === 'script' && snippets.scriptSnippet}
                  {activeCodeTab === 'iframe' && snippets.iframeSnippet}
                </pre>

                <div className="absolute top-2 right-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeCodeTab,
                        activeCodeTab === 'script' ? snippets.scriptSnippet : snippets.iframeSnippet
                      )
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white text-[11px] font-bold hover:bg-primary-dark transition-colors cursor-pointer shadow-xs"
                  >
                    {copiedSnippet === activeCodeTab ? (
                      <>
                        <Check size={12} /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Copy Code
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="mt-1.5 text-[10px] text-text-muted leading-relaxed">
                Tokens are sent strictly via HTTP headers. No tokens are exposed in public URLs or browser history.
              </p>
            </div>
          </div>

          {/* ─── RIGHT: LIVE WIDGET PREVIEW (5 cols) ───────────────── */}
          <div className="lg:col-span-5 p-6 bg-surface-subtle/30 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-text-muted">
                  <Eye size={14} className="text-primary" />
                  <span>Widget Preview</span>
                </div>
                <span className="text-[10px] font-medium text-text-muted">
                  {settings.widgetMode === WIDGET_MODES.FLOATING ? 'Floating Simulation' : 'Inline Simulation'}
                </span>
              </div>

              {/* MOCK BROWSER / HOST PAGE FRAME */}
              <div className="paper border border-border rounded-xl bg-surface text-text-primary shadow-sm overflow-hidden flex flex-col h-[480px] relative">
                {/* Browser address bar simulation */}
                <div className="bg-slate-100 border-b border-border px-3 py-1.5 flex items-center gap-2 text-[10px] text-slate-500 shrink-0">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 rounded-full bg-red-400"></div>
                    <div className="w-2 h-2 rounded-full bg-amber-400"></div>
                    <div className="w-2 h-2 rounded-full bg-emerald-400"></div>
                  </div>
                  <div className="bg-surface rounded px-2 py-0.5 text-[10px] text-slate-600 flex-1 truncate font-mono border border-slate-200">
                    https://client-portal.example.com
                  </div>
                </div>

                {/* Host Page Body Simulation */}
                <div className="flex-1 p-4 bg-slate-50/50 relative overflow-hidden flex flex-col justify-between">
                  <div className="space-y-2 opacity-30 select-none">
                    <div className="h-4 bg-slate-200 rounded w-1/3"></div>
                    <div className="h-2.5 bg-slate-200 rounded w-3/4"></div>
                    <div className="h-2.5 bg-slate-200 rounded w-1/2"></div>
                  </div>

                  {settings.widgetMode === WIDGET_MODES.FLOATING ? (
                    <>
                      {/* Floating Chat Window Simulation */}
                      {previewOpen && (
                        <div
                          className={`absolute ${
                            settings.widgetPosition === WIDGET_POSITIONS.BOTTOM_LEFT ? 'left-3' : 'right-3'
                          } bottom-16 w-64 h-80 rounded-2xl shadow-xl border flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
                            settings.theme === WIDGET_THEMES.DARK
                              ? 'ink bg-slate-900 border-slate-800 text-white'
                              : 'bg-surface border-slate-200 text-slate-900'
                          }`}
                        >
                          {/* Mini Header */}
                          <div
                            className={`px-3 py-2.5 flex items-center justify-between border-b shrink-0 ${
                              settings.theme === WIDGET_THEMES.DARK
                                ? 'ink bg-slate-900 border-slate-800'
                                : 'bg-surface border-slate-100'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className="w-6 h-6 rounded-lg flex items-center justify-center text-white shrink-0"
                                style={{ backgroundColor: settings.primaryColor }}
                              >
                                <svg viewBox="0 0 48 46" fill="currentColor" className="w-3.5 h-3.5" xmlns="http://www.w3.org/2000/svg">
                                  <path d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
                                </svg>
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate leading-tight">
                                  {settings.agentTitle || agent.name}
                                </div>
                                <div className="flex items-center gap-1 text-[9.5px] text-slate-400">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                  <span>Online</span>
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPreviewOpen(false)}
                              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                            >
                              <X size={12} />
                            </button>
                          </div>

                          {/* Mini Messages */}
                          <div
                            className={`flex-1 p-2.5 space-y-2 overflow-y-auto text-[11px] ${
                              settings.theme === WIDGET_THEMES.DARK ? 'ink bg-slate-950' : 'bg-slate-50/60'
                            }`}
                          >
                            <div className="flex items-start gap-1.5">
                              <div
                                className={`rounded-xl px-2.5 py-1.5 max-w-[85%] leading-relaxed border ${
                                  settings.theme === WIDGET_THEMES.DARK
                                    ? 'bg-violet-950/30 border-violet-900/50 text-slate-100'
                                    : 'bg-violet-50/80 border-violet-100 text-slate-800'
                                }`}
                              >
                                {settings.greetingMessage}
                              </div>
                            </div>

                            <div className="flex justify-end">
                              <div
                                className="rounded-xl px-2.5 py-1.5 text-white max-w-[80%]"
                                style={{ backgroundColor: settings.primaryColor }}
                              >
                                Can you answer our inquiries?
                              </div>
                            </div>

                            <div className="flex items-start gap-1.5">
                              <div
                                className={`rounded-xl px-2.5 py-1.5 max-w-[85%] leading-relaxed border ${
                                  settings.theme === WIDGET_THEMES.DARK
                                    ? 'bg-violet-950/30 border-violet-900/50 text-slate-100'
                                    : 'bg-violet-50/80 border-violet-100 text-slate-800'
                                }`}
                              >
                                Yes! I am powered by <strong>{agent.name}</strong>.
                              </div>
                            </div>
                          </div>

                          {/* Mini Input */}
                          <div
                            className={`p-2 border-t shrink-0 flex items-center gap-1.5 ${
                              settings.theme === WIDGET_THEMES.DARK
                                ? 'border-slate-800 ink bg-slate-900'
                                : 'border-slate-100 bg-surface'
                            }`}
                          >
                            <input
                              type="text"
                              disabled
                              placeholder={settings.placeholderText || 'Type a message…'}
                              className="w-full bg-transparent text-[11px] outline-none text-slate-400"
                            />
                            <div
                              className="w-5 h-5 rounded flex items-center justify-center text-white shrink-0"
                              style={{ backgroundColor: settings.primaryColor }}
                            >
                              <ExternalLink size={10} />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Floating Bubble Launcher */}
                      <button
                        type="button"
                        onClick={() => setPreviewOpen(!previewOpen)}
                        className={`absolute bottom-3 ${
                          settings.widgetPosition === WIDGET_POSITIONS.BOTTOM_LEFT ? 'left-3' : 'right-3'
                        } w-11 h-11 rounded-full text-white shadow-lg flex items-center justify-center cursor-pointer hover:scale-105 transition-transform`}
                        style={{ backgroundColor: settings.primaryColor }}
                        title="Toggle Widget Preview"
                      >
                        {previewOpen ? (
                          <X size={18} />
                        ) : (
                          <svg viewBox="0 0 48 46" fill="currentColor" className="w-5 h-5" xmlns="http://www.w3.org/2000/svg">
                            <path d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
                          </svg>
                        )}
                      </button>
                    </>
                  ) : (
                    /* Inline Embedded Panel Simulation */
                    <div
                      className={`w-full h-full rounded-xl border shadow-sm flex flex-col overflow-hidden ${
                        settings.theme === WIDGET_THEMES.DARK
                          ? 'ink bg-slate-900 border-slate-800 text-white'
                          : 'bg-surface border-slate-200 text-slate-900'
                      }`}
                    >
                      <div
                        className="px-3 py-2 text-white flex items-center justify-between shrink-0"
                        style={{ backgroundColor: settings.primaryColor }}
                      >
                        <span className="text-xs font-bold">{settings.agentTitle || agent.name}</span>
                        <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded">Embedded</span>
                      </div>
                      <div
                        className={`flex-1 p-3 space-y-2 text-[11px] overflow-y-auto ${
                          settings.theme === WIDGET_THEMES.DARK ? 'ink bg-slate-950' : 'bg-slate-50/60'
                        }`}
                      >
                        <div
                          className={`rounded-lg p-2 max-w-[85%] border ${
                            settings.theme === WIDGET_THEMES.DARK
                              ? 'ink bg-slate-800 border-slate-700 text-slate-100'
                              : 'bg-surface border-slate-200 text-slate-800'
                          }`}
                        >
                          {settings.greetingMessage}
                        </div>
                      </div>
                      <div className="p-2 border-t border-border flex items-center gap-1.5">
                        <input
                          type="text"
                          disabled
                          placeholder={settings.placeholderText || 'Type a message…'}
                          className="w-full bg-transparent text-[11px] text-slate-400 outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* PREVIEW ACTIONS */}
            <div className="mt-4 pt-3 border-t border-border flex items-center justify-between">
              <div className="text-[11px] text-text-muted">
                {pubStatus === 'active' ? (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    <CheckCircle2 size={12} /> Published to Web
                  </span>
                ) : (
                  <span>Ready to deploy</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {publication ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleUpdateSettings}
                    disabled={isSubmitting}
                    className="rounded-lg text-xs"
                  >
                    {isSubmitting ? 'Saving…' : 'Update Settings'}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handlePublishAgent}
                    disabled={isSubmitting}
                    className="rounded-lg text-xs"
                  >
                    {isSubmitting ? 'Publishing…' : 'Publish Agent'}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onClose}
                  className="rounded-lg text-xs"
                >
                  Done
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
