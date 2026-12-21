import React, { useState } from 'react';
import {
  X, Key, ShieldCheck, Lock, Eye, EyeOff, AlertTriangle,
  Loader2, CheckCircle2, RefreshCw, Sparkles
} from 'lucide-react';
import Button from '../Button';
import Badge from '../Badge';
import { useMcp } from '../../context/McpContext';

export default function McpReconnectModal({
  isOpen,
  onClose,
  connection,
  onSuccess = null,
}) {
  const { reconnectConnection, validateConnection, startOAuth } = useMcp();

  const [credential, setCredential] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  if (!isOpen || !connection) return null;

  const connectionId = connection.connection_id || connection.capability_id || connection.id;
  const version = connection.version || '1.0.0';
  const authMode = (connection.auth_mode || 'none').toLowerCase();
  const isEditableSecret = authMode === 'bearer_token' || authMode === 'bearer' || authMode === 'api_key';
  const isOAuth = authMode === 'oauth2';

  const handleReconnect = async () => {
    if (isEditableSecret && !credential.trim()) {
      setError('Please provide a replacement credential.');
      return;
    }

    setError('');
    setSuccessMessage('');
    setIsSubmitting(true);

    try {
      if (isEditableSecret) {
        await reconnectConnection(connectionId, version, credential.trim());
        setSuccessMessage('Credential updated and server connection verified.');
      } else if (isOAuth) {
        // Re-initiate OAuth flow for expired credentials
        const result = await startOAuth({
          name: connection.name,
          endpoint: connection.endpoint,
          template_ref: connection.template_ref || undefined,
        });
        if (result?.authorization_url) {
          window.open(result.authorization_url, 'mcp_oauth_reconnect', 'width=600,height=700');
          setSuccessMessage('OAuth authorization opened. Complete approval in the authorization window.');
        }
      } else {
        // Re-validate connection with no auth
        await validateConnection(connectionId, version);
        setSuccessMessage('Connection re-validated and active.');
      }

      if (onSuccess) {
        onSuccess(connection);
      }
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      console.error('Reconnect failed:', err);
      setError(err?.message || 'Failed to reconnect MCP server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-surface rounded-3xl max-w-lg w-full border border-border shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-8 py-6 border-b border-border/80 flex items-center justify-between bg-section-bg/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center text-primary font-black">
              <Key size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-text-primary tracking-tight">
                Reconnect — {connection.name}
              </h3>
              <p className="text-xs text-text-secondary font-medium">
                Update credentials or re-validate server connectivity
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

        {/* Content */}
        <div className="p-8 space-y-5">
          {error && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium flex items-start gap-3">
              <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{error}</div>
            </div>
          )}

          {successMessage && (
            <div className="p-4 rounded-2xl bg-green-50 border border-green-200 text-green-800 text-xs font-medium flex items-start gap-3">
              <CheckCircle2 size={16} className="text-green-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{successMessage}</div>
            </div>
          )}

          {/* Connection Summary */}
          <div className="p-4 bg-section-bg/60 rounded-2xl border border-border/60 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-text-secondary font-bold uppercase tracking-wider text-[10px]">Endpoint</span>
              <span className="font-mono text-text-primary truncate max-w-[280px]">{connection.endpoint || 'streamable_http'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary font-bold uppercase tracking-wider text-[10px]">Auth Scheme</span>
              <Badge variant="default" className="text-[10px] uppercase font-black">
                {authMode}
              </Badge>
            </div>
          </div>

          {/* Credential Form */}
          {isEditableSecret ? (
            <div className="space-y-2">
              <label className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center justify-between">
                <span>Replacement {authMode === 'api_key' ? 'API Key' : 'Bearer Token'}</span>
                <span className="text-[10px] text-text-secondary font-medium flex items-center gap-1">
                  <Lock size={10} /> Encrypted at rest
                </span>
              </label>
              <div className="relative">
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  placeholder="Enter new secret token or key..."
                  className="w-full px-4 py-3 bg-surface border border-border/80 rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret(!showSecret)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary p-1"
                >
                  {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                The replacement credential will be securely stored in your isolated user vault and validated immediately.
              </p>
            </div>
          ) : isOAuth ? (
            <div className="p-4 bg-blue-50/80 border border-blue-200 rounded-2xl text-blue-900 text-xs space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <Sparkles size={14} className="text-blue-600" />
                <span>OAuth 2.0 Delegated Session</span>
              </div>
              <p className="text-blue-800/90 leading-relaxed text-[11px]">
                OAuth tokens are automatically refreshed in the background. If authorization has expired or was revoked by the provider, click below to re-authorize.
              </p>
            </div>
          ) : (
            <div className="p-4 bg-gray-50 border border-border/80 rounded-2xl text-text-secondary text-xs space-y-1">
              <div className="font-bold text-text-primary">Anonymous / Public Connection</div>
              <p className="text-[11px] leading-relaxed">
                This MCP server does not use static credentials. Click below to test live health and discover tool updates.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-8 py-5 border-t border-border/80 bg-section-bg/40 flex items-center justify-end gap-3">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={isSubmitting}
            className="text-xs font-bold rounded-xl bg-surface"
          >
            Cancel
          </Button>

          <Button
            variant="primary"
            onClick={handleReconnect}
            disabled={isSubmitting}
            className="text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-primary/10"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <RefreshCw size={14} />
                <span>{isOAuth ? 'Re-authorize OAuth' : 'Reconnect & Validate'}</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
