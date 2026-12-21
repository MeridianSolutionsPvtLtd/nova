import React, { useState, useEffect, useRef } from 'react';
import {
  X, Plug, Blocks, ShieldCheck, Key, Globe, Eye, EyeOff,
  AlertTriangle, ArrowRight, ArrowLeft, Loader2, CheckCircle2,
  Lock, Sparkles, ExternalLink, RefreshCw
} from 'lucide-react';
import Button from '../Button';
import MicrosoftSetupPanel from './MicrosoftSetupPanel';
import Badge from '../Badge';
import { useMcp } from '../../context/McpContext';
import { apiInspectMcpServer, normalizeMcpTool } from '../../services/api';

export default function McpConnectionModal({
  isOpen,
  onClose,
  template = null,
  onSuccess = null,
}) {
  const { createConnection, startOAuth, fetchConnections } = useMcp();

  // ─── Universal Lifecycle States ──────────────────────────────
  // 'config' | 'oauth_client_input' | 'oauth_authorizing' | 'discovered'
  const [step, setStep] = useState('config');
  const [name, setName] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [authMode, setAuthMode] = useState('none');
  const [authPayload, setAuthPayload] = useState({});
  const [showSecrets, setShowSecrets] = useState({});
  const [discoveredTools, setDiscoveredTools] = useState([]);
  const [newlyCreatedConnection, setNewlyCreatedConnection] = useState(null);

  // OAuth Client Credentials (for providers requiring manual registration)
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthAuthMethod, setOauthAuthMethod] = useState('none');
  const [authUrl, setAuthUrl] = useState('');

  // Status flags
  const [isInspecting, setIsInspecting] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState('');
  const [inspectNotice, setInspectNotice] = useState(null);

  // Polling ref for OAuth popup
  const pollTimerRef = useRef(null);
  const popupWindowRef = useRef(null);

  // ─── Initialize Modal State on Open ──────────────────────────
  useEffect(() => {
    if (!isOpen) {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (popupWindowRef.current && !popupWindowRef.current.closed) {
        popupWindowRef.current.close();
      }
      return;
    }

    setError('');
    setInspectNotice(null);
    setStep('config');
    setDiscoveredTools([]);
    setNewlyCreatedConnection(null);
    setAuthUrl('');
    setOauthClientId('');
    setOauthClientSecret('');
    setOauthAuthMethod('none');

    if (template) {
      setName(template.name ? `My ${template.name}` : 'MCP Integration');
      setEndpoint(template.endpoint || template.default_endpoint || '');
      setAuthMode(template.auth_mode || 'none');

      // Initialize setup fields
      const initialPayload = {};
      if (Array.isArray(template.setup_fields)) {
        template.setup_fields.forEach((f) => {
          initialPayload[f.key || f.name] = '';
        });
      }
      setAuthPayload(initialPayload);
    } else {
      setName('Custom MCP Server');
      setEndpoint('');
      setAuthMode('none');
      setAuthPayload({});
    }
  }, [isOpen, template]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const isOfficialTemplate = Boolean(template);
  const isFixedEndpoint = Boolean(template?.is_fixed_endpoint);
  const setupFields = Array.isArray(template?.setup_fields) ? template.setup_fields : [];

  const handleFieldChange = (key, value) => {
    setAuthPayload((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSecretVisibility = (key) => {
    setShowSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // ─── Server Inspection (Auth Discovery) ──────────────────────
  const handleInspect = async () => {
    const targetEndpoint = endpoint.trim();
    if (!targetEndpoint) {
      setError('Please provide an endpoint URL to inspect.');
      return;
    }

    setError('');
    setInspectNotice(null);
    setIsInspecting(true);

    try {
      const result = await apiInspectMcpServer({ endpoint: targetEndpoint });
      const discoveredAuth = (result?.authentication_mode || 'none').toLowerCase();

      if (discoveredAuth !== 'unknown') {
        setAuthMode(discoveredAuth);
      }

      setInspectNotice({
        type: 'success',
        message: `Inspected successfully: Authentication mode is "${discoveredAuth}". Next action: "${result?.next_action || 'connect'}".`,
      });
    } catch (err) {
      console.warn('Inspection failed:', err);
      setError(err?.message || 'Server inspection failed. Ensure the server is online and allows CORS / HTTPS.');
    } finally {
      setIsInspecting(false);
    }
  };

  // ─── OAuth Start Flow ────────────────────────────────────────
  const triggerOAuthStart = async (overrideClientCredentials = false) => {
    setError('');
    setIsConnecting(true);

    try {
      const startPayload = {
        name: name.trim() || template?.name || 'MCP Integration',
      };

      if (template?.capability_id || template?.id) {
        startPayload.template_ref = {
          capability_id: template.capability_id || template.id,
          version: template.version || '1.0.0',
        };
      }

      if (!isFixedEndpoint && endpoint.trim()) {
        startPayload.endpoint = endpoint.trim();
      }

      if (overrideClientCredentials && oauthClientId.trim()) {
        startPayload.client_id = oauthClientId.trim();
        if (oauthClientSecret.trim()) {
          startPayload.client_secret = oauthClientSecret.trim();
        }
        startPayload.token_endpoint_auth_method = oauthAuthMethod;
      }

      const result = await startOAuth(startPayload);
      const authorizationUrl = result?.authorization_url;

      if (!authorizationUrl) {
        throw new Error('OAuth start response did not return an authorization URL.');
      }

      setAuthUrl(authorizationUrl);
      setStep('oauth_authorizing');

      // Open OAuth popup window
      const popup = window.open(
        authorizationUrl,
        'mcp_oauth_authorization',
        'width=650,height=750,menubar=no,toolbar=no,location=no,status=no'
      );
      popupWindowRef.current = popup;

      // Begin polling for the newly created connection
      startConnectionPolling(name.trim());
    } catch (err) {
      console.error('OAuth start failed:', err);
      const errMsg = err?.message || '';

      // Check if provider requires manual client ID
      if (
        errMsg.includes('oauth_client_registration_required') ||
        errMsg.includes('provide an OAuth client ID') ||
        errMsg.includes('cannot register this client automatically')
      ) {
        setStep('oauth_client_input');
        setError('This OAuth provider requires a pre-registered OAuth Client ID. Please supply it below.');
      } else {
        setError(errMsg || 'Failed to initiate OAuth authorization.');
      }
    } finally {
      setIsConnecting(false);
    }
  };

  // ─── Polling for OAuth Completion ────────────────────────────
  const startConnectionPolling = (connectionName) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    const startTime = Date.now();
    const timeoutMs = 10 * 60 * 1000; // 10 minutes

    pollTimerRef.current = setInterval(async () => {
      // Check timeout
      if (Date.now() - startTime > timeoutMs) {
        clearInterval(pollTimerRef.current);
        setError('OAuth authorization timed out. Please try again.');
        setStep('config');
        return;
      }

      try {
        const freshList = await fetchConnections();
        const items = Array.isArray(freshList) ? freshList : freshList?.items || [];

        // Match connection by template_ref or name created recently
        const matched = items.find((c) => {
          if (template?.capability_id) {
            return c.template_ref?.capability_id === template.capability_id;
          }
          return c.name === connectionName;
        });

        if (matched) {
          clearInterval(pollTimerRef.current);
          if (popupWindowRef.current && !popupWindowRef.current.closed) {
            popupWindowRef.current.close();
          }

          setNewlyCreatedConnection(matched);
          const tools = matched.validation?.tools || matched.health?.tools || [];
          setDiscoveredTools(tools.map(normalizeMcpTool).filter(Boolean));
          setStep('discovered');

          if (onSuccess) {
            onSuccess(matched);
          }
        }
      } catch (pollErr) {
        console.warn('Polling check error:', pollErr);
      }
    }, 2000);
  };

  // ─── Direct Connection Flow (Non-OAuth) ──────────────────────
  const triggerDirectConnect = async () => {
    setError('');
    setIsConnecting(true);

    try {
      // Primary credential resolution
      let credential = null;
      if (setupFields.length > 0) {
        const primaryField = setupFields.find((f) => f.secret) || setupFields[0];
        credential = authPayload[primaryField.key || primaryField.name] || null;
      } else if (authPayload.credential || authPayload.token || authPayload.api_key) {
        credential = authPayload.credential || authPayload.token || authPayload.api_key;
      }

      const payload = {
        name: name.trim() || template?.name || 'MCP Integration',
      };

      if (template?.capability_id || template?.id) {
        payload.template_ref = {
          capability_id: template.capability_id || template.id,
          version: template.version || '1.0.0',
        };
      }

      if (!isFixedEndpoint && endpoint.trim()) {
        payload.endpoint = endpoint.trim();
      }

      payload.authentication_mode = authMode;
      if (credential) {
        payload.credential = credential;
      }

      const result = await createConnection(payload);
      const createdConn = result?.connection || { name: payload.name };
      setNewlyCreatedConnection(createdConn);

      const tools = result?.validation?.tools || [];
      setDiscoveredTools(tools.map(normalizeMcpTool).filter(Boolean));
      setStep('discovered');

      if (onSuccess) {
        onSuccess(createdConn);
      }
    } catch (err) {
      console.error('Failed to create MCP connection:', err);
      popupWindowRef.current?.close();
      setError(err?.message || 'Failed to connect to the MCP server. Please check endpoint and credentials.');
    } finally {
      setIsConnecting(false);
    }
  };

  // ─── Main Connect Handler ────────────────────────────────────
  const handleConnect = async () => {
    if (!name.trim()) {
      setError('Please provide a connection name.');
      return;
    }
    if (!isFixedEndpoint && !endpoint.trim()) {
      setError('Please provide an MCP server endpoint URL.');
      return;
    }

    if (authMode === 'oauth2') {
      await triggerOAuthStart(false);
    } else {
      // Reserve during the user gesture; generic servers close it after discovery.
      if (authMode === 'bearer_token') popupWindowRef.current = window.open('about:blank', '_blank', 'width=650,height=750');
      await triggerDirectConnect();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-surface rounded-3xl max-w-xl w-full border border-border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* ─── Modal Header ───────────────────────────────────────── */}
        <div className="px-8 py-6 border-b border-border/80 flex items-center justify-between bg-section-bg/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center text-primary font-black">
              {template ? <Plug size={20} /> : <Blocks size={20} />}
            </div>
            <div>
              <h3 className="text-base font-black text-text-primary tracking-tight">
                {template ? `Connect ${template.name}` : 'Connect Custom MCP Server'}
              </h3>
              <p className="text-xs text-text-secondary font-medium">
                {step === 'config' && 'Configure endpoint and credentials'}
                {step === 'oauth_client_input' && 'Supply OAuth Client ID & Secret'}
                {step === 'oauth_authorizing' && 'Complete authorization in browser window'}
                {step === 'discovered' && 'Connection verified & tools discovered'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary hover:bg-surface rounded-xl transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* ─── Modal Body ─────────────────────────────────────────── */}
        <div className="p-8 overflow-y-auto space-y-5 flex-1">
          {/* Error Banner */}
          {error && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium flex items-start gap-3">
              <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{error}</div>
              <button
                onClick={() => setError('')}
                className="text-red-500 hover:text-red-700"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Inspect Notice */}
          {inspectNotice && (
            <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium flex items-start gap-3">
              <ShieldCheck size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{inspectNotice.message}</div>
            </div>
          )}

          {/* ─── STEP 1: CONFIGURATION FORM ─────────────────────── */}
          {step === 'config' && (
            <div className="space-y-5">
              {/* Connection Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                  Connection Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. My Workspace Integration"
                  className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
                />
              </div>

              {/* Endpoint URL */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-text-primary uppercase tracking-wider">
                    Endpoint URL
                  </label>
                  {template?.documentation_url && (
                    <a
                      href={template.documentation_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                    >
                      <span>Documentation</span>
                      <ExternalLink size={10} />
                    </a>
                  )}
                </div>
                <div className="relative">
                  <Globe
                    size={16}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary"
                  />
                  <input
                    type="url"
                    value={endpoint}
                    readOnly={isFixedEndpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                    placeholder="https://mcp.example.com/v1"
                    className={`w-full pl-11 pr-4 py-3 rounded-xl text-sm font-mono transition-all ${
                      isFixedEndpoint
                        ? 'bg-gray-50 border border-border/60 text-text-secondary cursor-not-allowed'
                        : 'bg-surface border border-border/80 text-text-primary focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none'
                    }`}
                  />
                </div>
                {isFixedEndpoint && (
                  <p className="text-[11px] text-text-secondary font-medium">
                    Pre-configured official template endpoint managed by the platform.
                  </p>
                )}
              </div>

              {/* Authentication Scheme Selector (Custom servers only) */}
              {!isOfficialTemplate && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                    Authentication Scheme
                  </label>
                  <select
                    value={authMode}
                    onChange={(e) => setAuthMode(e.target.value)}
                    className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-bold text-text-primary focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
                  >
                    <option value="none">Anonymous / Public (None)</option>
                    <option value="bearer_token">Bearer Token / Personal Access Token</option>
                    <option value="api_key">API Key</option>
                    <option value="oauth2">OAuth 2.0 (Dynamic Authorization)</option>
                  </select>
                </div>
              )}

              {/* Dynamic Setup Fields (Template with static credential fields) */}
              {setupFields.length > 0 && authMode !== 'oauth2' && (
                <div className="space-y-4 pt-2 border-t border-border/60">
                  <h4 className="text-xs font-black text-text-primary uppercase tracking-wider">
                    Required Credentials
                  </h4>
                  {setupFields.map((field) => {
                    const fieldKey = field.key || field.name;
                    const isVisible = showSecrets[fieldKey];

                    return (
                      <div key={fieldKey} className="space-y-1.5">
                        <label className="text-xs font-bold text-text-primary flex items-center justify-between">
                          <span>
                            {field.label || fieldKey}
                            {field.required && <span className="text-red-500 ml-1">*</span>}
                          </span>
                          {field.secret && (
                            <span className="text-[10px] text-text-secondary font-medium flex items-center gap-1">
                              <Lock size={10} /> Encrypted at rest
                            </span>
                          )}
                        </label>

                        <div className="relative">
                          <input
                            type={field.secret && !isVisible ? 'password' : 'text'}
                            value={authPayload[fieldKey] || ''}
                            onChange={(e) => handleFieldChange(fieldKey, e.target.value)}
                            placeholder={field.placeholder || `Enter ${field.label || fieldKey}`}
                            className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all pr-10"
                          />
                          {field.secret && (
                            <button
                              type="button"
                              onClick={() => toggleSecretVisibility(fieldKey)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary p-1"
                            >
                              {isVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Fallback credential input for non-template custom auth */}
              {!isOfficialTemplate && (authMode === 'bearer_token' || authMode === 'api_key') && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                    {authMode === 'bearer_token' ? 'Bearer Token' : 'API Key'}
                  </label>
                  <div className="relative">
                    <Key
                      size={16}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary"
                    />
                    <input
                      type={showSecrets.custom ? 'text' : 'password'}
                      value={authPayload.credential || ''}
                      onChange={(e) => handleFieldChange('credential', e.target.value)}
                      placeholder="Enter secret token or key..."
                      className="w-full pl-11 pr-10 py-3 bg-surface border border-border/80 rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => toggleSecretVisibility('custom')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary p-1"
                    >
                      {showSecrets.custom ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              {/* OAuth Notice */}
              {authMode === 'oauth2' && (
                <div className="p-4 bg-blue-50/80 border border-blue-200 rounded-2xl text-blue-900 text-xs space-y-1.5">
                  <div className="font-bold flex items-center gap-1.5">
                    <Sparkles size={14} className="text-blue-600" />
                    <span>OAuth 2.0 Authorization Flow</span>
                  </div>
                  <p className="text-blue-800/90 leading-relaxed text-[11px]">
                    Connecting will initiate a secure OAuth 2.1 PKCE handshake. An authorization window will open to grant delegated access without exposing your password.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ─── STEP: MANUAL OAUTH CLIENT INPUT ────────────────── */}
          {step === 'oauth_client_input' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-2xl text-amber-900 text-xs space-y-1">
                <h4 className="font-bold">OAuth Client ID Required</h4>
                <p className="text-[11px] leading-relaxed">
                  This provider requires an OAuth Client ID registered in their developer console. Enter your credentials below.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                  Client ID <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  placeholder="e.g. 12345678-abcd-..."
                  className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-mono focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                  Client Secret (Optional)
                </label>
                <input
                  type="password"
                  value={oauthClientSecret}
                  onChange={(e) => setOauthClientSecret(e.target.value)}
                  placeholder="Enter client secret if required..."
                  className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-mono focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-primary uppercase tracking-wider block">
                  Token Auth Method
                </label>
                <select
                  value={oauthAuthMethod}
                  onChange={(e) => setOauthAuthMethod(e.target.value)}
                  className="w-full px-4 py-2.5 bg-surface border border-border/80 rounded-xl text-xs font-bold text-text-primary"
                >
                  <option value="none">none (Public / PKCE)</option>
                  <option value="client_secret_post">client_secret_post</option>
                  <option value="client_secret_basic">client_secret_basic</option>
                </select>
              </div>
            </div>
          )}

          {/* ─── STEP: AWAITING OAUTH AUTHORIZATION ─────────────── */}
          {step === 'oauth_authorizing' && (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 bg-primary/10 text-primary rounded-2xl flex items-center justify-center mx-auto animate-pulse">
                <Loader2 size={32} className="animate-spin" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-text-primary">
                  Awaiting Authorization...
                </h4>
                <p className="text-xs text-text-secondary max-w-sm mx-auto leading-relaxed">
                  Please complete the authorization prompt in the browser window. Once approved, this integration will connect automatically.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (authUrl) {
                      window.open(authUrl, 'mcp_oauth_authorization', 'width=650,height=750');
                    }
                  }}
                  className="text-xs font-bold text-primary hover:underline flex items-center gap-1.5 mx-auto"
                >
                  <RefreshCw size={12} />
                  <span>Reopen Authorization Window</span>
                </button>
              </div>
            </div>
          )}

          {/* ─── STEP: DISCOVERED TOOLS REVIEW ──────────────────── */}
          {step === 'discovered' && newlyCreatedConnection && <MicrosoftSetupPanel connection={newlyCreatedConnection} autoStart={authMode === 'bearer_token'} popupRef={popupWindowRef} />}
          {step === 'discovered' && (
            <div className="space-y-4">
              <div className="p-4 bg-green-50/80 border border-green-200 rounded-2xl text-green-900 text-xs flex items-center gap-3">
                <CheckCircle2 size={20} className="text-green-600 shrink-0" />
                <div>
                  <h4 className="font-bold">Connection Established!</h4>
                  <p className="text-[11px] opacity-90">
                    "{newlyCreatedConnection?.name || name}" is verified and active. Discovered tools are now available for your AI agents.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-text-primary uppercase tracking-wider">
                    Discovered Tools ({discoveredTools.length})
                  </h4>
                  <span className="text-[10px] font-bold text-text-secondary">
                    Live MCP operations
                  </span>
                </div>

                {discoveredTools.length === 0 ? (
                  <div className="p-6 bg-section-bg rounded-2xl text-center border border-border/60">
                    <p className="text-xs font-medium text-text-secondary">
                      No tools were directly discovered during initial validation. You can manage or refresh tools at any time via the Manage Tools action.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                    {discoveredTools.map((tool, idx) => (
                      <div
                        key={tool.name || idx}
                        className="p-3.5 bg-surface border border-border/80 rounded-xl space-y-1 shadow-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-mono font-bold text-text-primary">
                            {tool.name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {tool.risk_level && (
                              <Badge
                                variant={
                                  tool.risk_level === 'write' || tool.risk_level === 'destructive'
                                    ? 'warning'
                                    : 'default'
                                }
                                className="text-[9px] uppercase font-black"
                              >
                                {tool.risk_level}
                              </Badge>
                            )}
                            {tool.requires_approval && (
                              <Badge variant="danger" className="text-[9px] uppercase font-black">
                                Approval Req.
                              </Badge>
                            )}
                          </div>
                        </div>
                        {tool.description && (
                          <p className="text-[11px] text-text-secondary leading-relaxed line-clamp-2">
                            {tool.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ─── Modal Footer ───────────────────────────────────────── */}
        <div className="px-8 py-5 border-t border-border/80 bg-section-bg/40 flex items-center justify-between gap-3">
          {step === 'oauth_client_input' ? (
            <Button
              variant="ghost"
              onClick={() => setStep('config')}
              disabled={isConnecting}
              className="text-xs font-bold rounded-xl flex items-center gap-1.5"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </Button>
          ) : step === 'discovered' ? (
            <div />
          ) : (
            <Button
              variant="secondary"
              onClick={onClose}
              disabled={isInspecting || isConnecting}
              className="text-xs font-bold rounded-xl bg-surface"
            >
              Cancel
            </Button>
          )}

          <div className="flex items-center gap-2">
            {step === 'config' && !isOfficialTemplate && (
              <Button
                variant="secondary"
                onClick={handleInspect}
                disabled={isInspecting || isConnecting || !endpoint.trim()}
                className="text-xs font-bold rounded-xl bg-surface flex items-center gap-1.5"
              >
                {isInspecting ? (
                  <>
                    <Loader2 size={14} className="animate-spin text-primary" />
                    <span>Inspecting...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck size={14} />
                    <span>Inspect Server</span>
                  </>
                )}
              </Button>
            )}

            {step === 'oauth_client_input' && (
              <Button
                variant="primary"
                onClick={() => triggerOAuthStart(true)}
                disabled={isConnecting || !oauthClientId.trim()}
                className="text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                {isConnecting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Initiating...</span>
                  </>
                ) : (
                  <>
                    <span>Authorize with Client ID</span>
                    <ArrowRight size={14} />
                  </>
                )}
              </Button>
            )}

            {step === 'config' && (
              <Button
                variant="primary"
                onClick={handleConnect}
                disabled={isInspecting || isConnecting}
                className="text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-primary/10"
              >
                {isConnecting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <>
                    <span>{authMode === 'oauth2' ? 'Start Authorization' : 'Connect Server'}</span>
                    <ArrowRight size={14} />
                  </>
                )}
              </Button>
            )}

            {step === 'discovered' && (
              <Button
                variant="primary"
                onClick={onClose}
                className="text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-primary/10"
              >
                <span>Done</span>
                <CheckCircle2 size={14} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
