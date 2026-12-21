import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, ExternalLink, Loader2 } from 'lucide-react';
import { apiMicrosoftMcpSetup } from '../../services/mcp.api';

/** Optional server-advertised setup, reused for first connect and later renewal.
 * Poll server-owned flow state, not popup URLs or consent flags from an old run.
 * No credentials, Microsoft tokens or setup secrets are stored in this component.
 */
export default function MicrosoftSetupPanel({ connection, autoStart = false, popupRef }) {
  const [metadata, setMetadata] = useState(null);
  const [resources, setResources] = useState({});
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const generation = useRef(0);
  const timer = useRef(null);
  const localPopup = useRef(null);
  const popup = popupRef || localPopup;
  const id = connection?.connection_id;
  const version = connection?.version;

  async function authorize(resource, existingPopup = null) {
    if (busy) return;
    const seq = generation.current;
    const current = () => seq === generation.current;
    // Reserve the window during the click; blocked popups get a retry button.
    const win = existingPopup || window.open('about:blank', '_blank', 'width=650,height=750');
    popup.current = win;
    setError('');
    if (!win) { setError('Allow popups, then choose Authorize Microsoft again.'); return; }
    setBusy(resource);
    try {
      const result = await apiMicrosoftMcpSetup(id, version, 'start', { resource });
      if (!current()) { win.close(); return; }
      const url = new URL(result.authorization_url);
      if (url.protocol !== 'https:' || url.host !== 'login.microsoftonline.com') throw new Error('Invalid Microsoft authorization address');
      // Prevent a remote page from navigating the Nova opener. Completion is
      // read through authenticated Nova polling, so no postMessage is needed.
      win.opener = null;
      win.location.replace(url.href);
      setMessage(`Complete ${resource === 'graph' ? 'Graph' : 'Partner Center'} authorization in the Microsoft window.`);
      const deadline = Date.now() + result.expires_in * 1000;
      async function poll() {
        if (!current()) return;
        try {
          const state = await apiMicrosoftMcpSetup(id, version, 'status', { flow_id: result.flow_id });
          if (!current()) return;
          setResources(state.resources || {});
          if (state.flow_status === 'connected') {
            win.close(); setBusy(''); setMessage('Microsoft consent saved. Run a relevant tool to verify API access.'); return;
          }
          if (state.flow_status !== 'pending' || Date.now() >= deadline) throw new Error('Authorization failed or expired. Try again as the configured Microsoft administrator.');
          if (win.closed) throw new Error('Microsoft window closed before completion was confirmed. You can authorize again.');
          timer.current = setTimeout(poll, 4000);
        } catch (failure) {
          if (current()) { setError(failure.message); setBusy(''); win.close(); }
        }
      }
      timer.current = setTimeout(poll, 1500);
    } catch (failure) {
      win.close();
      if (current()) { setError(failure.message); setBusy(''); }
    }
  }

  useEffect(() => {
    const seq = ++generation.current;
    let active = true;
    setMetadata(null); setError(''); setBusy(''); setResources({}); setMessage('');
    if (!id || !version) return undefined;
    (async () => {
      try {
        const meta = await apiMicrosoftMcpSetup(id, version);
        if (!active) return;
        setMetadata(meta);
        if (!meta.supported || !meta.enabled || !meta.can_authorize) { popup.current?.close(); return; }
        const state = await apiMicrosoftMcpSetup(id, version, 'status');
        if (!active) return;
        setResources(state.resources || {});
        if (autoStart && !state.resources?.graph?.consent_completed) {
          await authorize('graph', popup.current && !popup.current.closed ? popup.current : null);
        } else popup.current?.close();
      } catch (failure) {
        if (active) { setError(failure.message); popup.current?.close(); }
      }
    })();
    return () => {
      active = false;
      if (generation.current === seq) generation.current += 1;
      clearTimeout(timer.current);
      popup.current?.close();
    };
    // A connection/version is the lifecycle boundary. State updates must not
    // start another authorization or reset a live popup.
  }, [id, version]);

  if (!metadata?.supported && !error) return null;
  return <section className="rounded-2xl border border-primary/20 bg-primary/5 p-5 space-y-3" aria-label="Microsoft authorization">
    <div className="flex items-center gap-2 font-bold text-text-primary"><ShieldCheck size={18} /> Microsoft API authorization</div>
    <p className="text-xs text-text-secondary">The MCP connection is saved. Application read tools keep their existing access. Delegated tools require the configured Microsoft administrator to authorize each resource.</p>
    {metadata?.supported && !metadata.enabled && <p className="text-xs text-amber-800">Delegated setup is disabled on this MCP server. Ask the deployment administrator to enable the existing central Microsoft connection configuration.</p>}
    {metadata?.enabled && !metadata.can_authorize && <p className="text-xs text-amber-800">A Nova platform administrator who owns this connection must authorize Microsoft.</p>}
    {metadata?.enabled && metadata.can_authorize && ['graph', 'partner'].map(resource => <div key={resource} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white p-3">
      <div className="text-xs"><strong>{resource === 'graph' ? 'Microsoft Graph' : 'Partner Center (optional)'}</strong><p className="text-text-secondary mt-1">{resources[resource]?.consent_completed ? 'Consent saved; live API access not yet verified' : 'Not authorized for delegated tools'}</p></div>
      <button type="button" onClick={() => authorize(resource)} disabled={Boolean(busy)} className="text-xs font-bold text-primary disabled:opacity-50 flex items-center gap-1">
        {busy === resource ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
        {busy === resource ? 'Waiting' : resources[resource]?.consent_completed ? 'Reconnect' : 'Authorize Microsoft'}
      </button>
    </div>)}
    {message && <p role="status" className="text-xs text-text-secondary">{message}</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </section>;
}
