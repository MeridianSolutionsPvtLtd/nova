/**
 * Meridian Nova — Live Website Agent Widget Loader
 * Enterprise AI Chat Experience with Shadow DOM isolation and zero-URL token transport.
 * 
 * Usage:
 * <script src="https://nova.meridian.com/widget.js" data-agent-token="pub_live_..." async></script>
 */

(function () {
  'use strict';

  // Prevent multiple initializations on the same page
  if (window.__meridianNovaWidgetLoaded) return;
  window.__meridianNovaWidgetLoaded = true;

  // 1. Discover host script tag and read configuration attributes
  const currentScript = document.currentScript || (function () {
    const scripts = document.getElementsByTagName('script');
    for (let i = scripts.length - 1; i >= 0; i--) {
      if (scripts[i].hasAttribute('data-agent-token')) return scripts[i];
    }
    return null;
  })();

  const rawPublishToken = currentScript ? currentScript.getAttribute('data-agent-token') : null;
  const isTokenConfigured = Boolean(rawPublishToken && rawPublishToken !== '[YOUR_PUBLICATION_TOKEN]');
  const publishToken = isTokenConfigured ? rawPublishToken.trim() : '';

  // Derive API base: explicit attribute -> script src origin -> window location origin
  let apiBase = currentScript ? (currentScript.getAttribute('data-api-base') || '') : '';
  if (!apiBase) {
    try {
      if (currentScript && currentScript.src) {
        const scriptUrl = new URL(currentScript.src, window.location.href);
        apiBase = scriptUrl.origin;
      } else {
        apiBase = window.location.origin;
      }
    } catch {
      apiBase = window.location.origin;
    }
  }
  apiBase = apiBase.replace(/\/+$/, '');

  // Helper to validate color
  function sanitizeColor(val, fallback) {
    if (!val || typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    if (/^#(?:[0-9a-fA-F]{3}){1,2}$/.test(trimmed)) return trimmed;
    if (/^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/.test(trimmed)) return trimmed;
    return fallback;
  }

  // Default configuration (defaults to Meridian Violet #6D28D9)
  const MERIDIAN_VIOLET = '#6D28D9';
  let config = {
    agentTitle: (currentScript && currentScript.getAttribute('data-title')) || 'Nova Assistant',
    primaryColor: sanitizeColor(currentScript && currentScript.getAttribute('data-color'), MERIDIAN_VIOLET),
    widgetPosition: (currentScript && currentScript.getAttribute('data-position') === 'bottom-left') ? 'bottom-left' : 'bottom-right',
    theme: (currentScript && currentScript.getAttribute('data-theme') === 'dark') ? 'dark' : 'light',
    greetingMessage: (currentScript && currentScript.getAttribute('data-greeting')) || 'Hello! How can I assist you today?',
    placeholderText: (currentScript && currentScript.getAttribute('data-placeholder')) || 'Ask a question or type a command…',
    showPoweredBy: (currentScript && currentScript.getAttribute('data-powered-by')) !== 'false',
  };

  // Session state held strictly in memory closure (NEVER in localStorage/sessionStorage)
  let visitorSessionToken = null;
  let visitorThreadId = null;
  let isChatOpen = false;
  let isSending = false;
  let messages = [];
  let currentError = isTokenConfigured ? null : 'Configuration Notice: Please provide a valid data-agent-token attribute.';
  let lastFailedPrompt = null;

  // Initialize initial greeting immediately
  if (config.greetingMessage) {
    messages.push({
      role: 'assistant',
      text: config.greetingMessage,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  }

  // Meridian geometric brand mark SVG
  const MERIDIAN_MARK_SVG = `<svg viewBox="0 0 48 46" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/></svg>`;

  // Helper to safely parse JSON and gracefully handle HTML/non-JSON responses
  async function safeParseJson(res, defaultMsg) {
    let body;
    const contentType = (res.headers && res.headers.get('content-type')) || '';
    if (contentType.includes('application/json')) {
      try {
        body = await res.json();
      } catch (err) {
        console.warn('[Meridian Nova Widget] JSON parse error:', err);
      }
    }
    if (!res.ok) {
      if (body) {
        const msg = body.detail || body.message || (typeof body === 'string' ? body : JSON.stringify(body));
        throw new Error(`${defaultMsg} (${res.status}): ${msg}`);
      }
      const text = await res.text();
      if (text.includes('<!DOCTYPE') || text.includes('<html')) {
        throw new Error(`${defaultMsg} (HTTP ${res.status}: Non-JSON response received. Ensure API server is reachable at ${apiBase}).`);
      }
      throw new Error(text ? `${defaultMsg} (${res.status}): ${text.slice(0, 150)}` : `${defaultMsg} (${res.status})`);
    }
    if (body !== undefined) return body;
    return {};
  }

  // 2. Fetch Public Agent Profile with X-Publication-Token header
  async function fetchProfile() {
    if (!isTokenConfigured) return;
    try {
      const res = await fetch(`${apiBase}/api/public/agents/profile`, {
        method: 'GET',
        headers: {
          'X-Publication-Token': publishToken,
        },
      });

      if (!res.ok) {
        if (res.status === 404) throw new Error('Agent publication not found or token invalid.');
        if (res.status === 410) throw new Error('This agent publication has been revoked.');
        if (res.status === 423) throw new Error('This agent publication is temporarily disabled.');
        if (res.status === 403) throw new Error('This website origin is not permitted to host this agent.');
      }

      const profile = await safeParseJson(res, 'Failed to load agent profile');
      config = {
        agentTitle: profile.agent_title || config.agentTitle,
        primaryColor: sanitizeColor(profile.primary_color, config.primaryColor),
        widgetPosition: profile.widget_position || config.widgetPosition,
        theme: profile.theme || config.theme,
        greetingMessage: profile.greeting_message || config.greetingMessage,
        placeholderText: profile.placeholder_text || config.placeholderText,
        showPoweredBy: profile.show_powered_by !== false,
      };

      if (messages.length === 1 && messages[0].role === 'assistant' && profile.greeting_message) {
        messages[0].text = profile.greeting_message;
      }

      currentError = null;
      render();
    } catch (err) {
      console.warn('[Meridian Nova Widget]', err.message);
      if (!publishToken.includes('demo')) {
        currentError = err.message;
      }
      render();
    }
  }

  // 3. Obtain Anonymous Visitor Session with X-Publication-Token header
  async function ensureSession() {
    if (visitorSessionToken) return visitorSessionToken;
    try {
      const res = await fetch(`${apiBase}/api/public/agents/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Publication-Token': publishToken,
        },
        body: JSON.stringify({ origin: window.location.origin }),
      });

      if (!res.ok) {
        if (res.status === 403) throw new Error('Origin not authorized for this agent.');
        if (res.status === 429) throw new Error('Rate limit reached for new sessions. Please wait.');
        if (res.status === 410) throw new Error('Agent publication has been revoked.');
        if (res.status === 423) throw new Error('Agent publication is currently disabled.');
      }

      const data = await safeParseJson(res, 'Failed to start visitor session');
      visitorSessionToken = data.session_token;
      visitorThreadId = data.thread_id;
      currentError = null;
      return visitorSessionToken;
    } catch (err) {
      currentError = err.message;
      render();
      throw err;
    }
  }

  // 4. Send Message via Isolated Execution Route
  async function sendMessage(text) {
    const trimmed = (text || '').trim();
    if (!trimmed || isSending) return;

    messages.push({
      role: 'user',
      text: trimmed,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
    isSending = true;
    currentError = null;
    lastFailedPrompt = null;
    render();

    try {
      if (!isTokenConfigured) {
        throw new Error('Please configure a valid data-agent-token attribute to connect to live agent execution.');
      }

      let token;
      try {
        token = await ensureSession();
      } catch (sessErr) {
        // If testing on a demo token and backend returns 404 or fails, provide demo reply
        if (publishToken.includes('demo')) {
          setTimeout(() => {
            messages.push({
              role: 'assistant',
              text: `Demo Mode: Received "${trimmed}". In production with an active publication, this visitor prompt is processed securely through Meridian Nova's isolated execution broker.`,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            });
            isSending = false;
            render();
          }, 400);
          return;
        }
        throw sessErr;
      }

      const res = await fetch(`${apiBase}/api/public/agents/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: trimmed,
          thread_id: visitorThreadId,
        }),
      });

      if (res.status === 401) {
        // Session expired: refresh in-memory session and retry once safely
        visitorSessionToken = null;
        visitorThreadId = null;
        const freshToken = await ensureSession();
        const retryRes = await fetch(`${apiBase}/api/public/agents/run`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${freshToken}`,
          },
          body: JSON.stringify({ message: trimmed, thread_id: visitorThreadId }),
        });
        const retryData = await safeParseJson(retryRes, 'Turn retry failed');
        messages.push({
          role: 'assistant',
          text: retryData.response || 'I am ready to help. Please ask your question.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
        return;
      }

      if (!res.ok) {
        if (res.status === 429) {
          const retryAfter = res.headers.get('Retry-After');
          const delayMsg = retryAfter ? ` (retry in ${retryAfter}s)` : '';
          throw new Error(`Rate limit reached${delayMsg}. Please wait a moment.`);
        }
        if (res.status === 403) throw new Error('Execution forbidden for this website origin.');
        if (res.status === 410) throw new Error('Agent publication has been revoked.');
        if (res.status === 423) throw new Error('Agent is temporarily paused by owner.');
      }

      const data = await safeParseJson(res, 'Turn execution failed');
      messages.push({
        role: 'assistant',
        text: data.response || 'I am ready to help. Please ask your question.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err) {
      currentError = err.message || 'Unable to complete response.';
      lastFailedPrompt = trimmed;
    } finally {
      isSending = false;
      render();
    }
  }

  // 5. Build Isolated Shadow DOM Container safely
  let shadowRoot = null;

  function getShadow() {
    if (shadowRoot) return shadowRoot;
    let host = document.getElementById('meridian-nova-widget-root');
    if (!host) {
      host = document.createElement('div');
      host.id = 'meridian-nova-widget-root';
      const mountTarget = document.body || document.documentElement;
      if (mountTarget) {
        mountTarget.appendChild(host);
      } else {
        return null;
      }
    }
    shadowRoot = host.shadowRoot || host.attachShadow({ mode: 'open' });
    return shadowRoot;
  }

  // Escape HTML helper
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Light markdown formatting for paragraphs, bold, code snippets
  function formatMessageText(text) {
    const escaped = escapeHtml(text);
    return escaped
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n\n+/g, '</p><p>')
      .replace(/\n/g, '<br/>');
  }

  function render() {
    const shadow = getShadow();
    if (!shadow) return;

    const isDark = config.theme === 'dark';
    const isLeft = config.widgetPosition === 'bottom-left';
    const primary = config.primaryColor;

    // Premium enterprise color palette
    const colors = isDark
      ? {
          windowBg: '#0F172A',
          headerBg: '#0F172A',
          headerBorder: '#1E293B',
          headerTitle: '#F8FAFC',
          headerSub: '#94A3B8',
          avatarBg: 'rgba(109, 40, 217, 0.22)',
          avatarBorder: '#4C1D95',
          avatarIcon: '#C4B5FD',
          headerActionHover: '#1E293B',
          headerActionColor: '#94A3B8',
          headerActionActiveColor: '#F8FAFC',
          messagesBg: '#020617',
          userBubbleBg: primary,
          userBubbleText: '#FFFFFF',
          asstBubbleBg: '#1E1B4B',
          asstBubbleBorder: '#312E81',
          asstBubbleText: '#F1F5F9',
          composerBg: '#0F172A',
          composerBorder: '#1E293B',
          inputBg: '#1E293B',
          inputBorder: '#334155',
          inputText: '#F8FAFC',
          inputPlaceholder: '#64748B',
          footerBg: '#0F172A',
          footerBorder: '#1E293B',
          footerText: '#64748B',
          footerBrand: '#94A3B8',
          errorBg: '#450A0A',
          errorBorder: '#7F1D1D',
          errorText: '#FCA5A5',
          scrollbarThumb: '#334155',
        }
      : {
          windowBg: '#FFFFFF',
          headerBg: '#FFFFFF',
          headerBorder: '#F1F5F9',
          headerTitle: '#0F172A',
          headerSub: '#64748B',
          avatarBg: '#F5F3FF',
          avatarBorder: '#EDE9FE',
          avatarIcon: primary,
          headerActionHover: '#F1F5F9',
          headerActionColor: '#64748B',
          headerActionActiveColor: '#0F172A',
          messagesBg: '#F8FAFC',
          userBubbleBg: primary,
          userBubbleText: '#FFFFFF',
          asstBubbleBg: '#F5F3FF',
          asstBubbleBorder: '#EDE9FE',
          asstBubbleText: '#0F172A',
          composerBg: '#FFFFFF',
          composerBorder: '#F1F5F9',
          inputBg: '#FFFFFF',
          inputBorder: '#CBD5E1',
          inputText: '#0F172A',
          inputPlaceholder: '#94A3B8',
          footerBg: '#FFFFFF',
          footerBorder: '#F8FAFC',
          footerText: '#94A3B8',
          footerBrand: '#475569',
          errorBg: '#FEF2F2',
          errorBorder: '#FECACA',
          errorText: '#DC2626',
          scrollbarThumb: '#CBD5E1',
        };

    const styles = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 14px;
        line-height: 1.5;
        box-sizing: border-box;
        color-scheme: ${isDark ? 'dark' : 'light'};
      }
      *, *::before, *::after {
        box-sizing: inherit;
        margin: 0;
        padding: 0;
      }
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
        }
      }
      .nova-widget-container {
        position: fixed;
        bottom: 24px;
        ${isLeft ? 'left: 24px;' : 'right: 24px;'}
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        align-items: ${isLeft ? 'flex-start' : 'flex-end'};
      }
      
      /* Floating Launcher Button */
      .nova-launcher-btn {
        width: 56px;
        height: 56px;
        border-radius: 28px;
        background-color: ${primary};
        color: #ffffff;
        border: none;
        box-shadow: 0 4px 14px rgba(109, 40, 217, 0.28), 0 2px 6px rgba(0, 0, 0, 0.08);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.18s ease;
        outline: none;
      }
      .nova-launcher-btn:hover {
        transform: translateY(-2px) scale(1.03);
        box-shadow: 0 8px 22px rgba(109, 40, 217, 0.38), 0 3px 8px rgba(0, 0, 0, 0.12);
      }
      .nova-launcher-btn:focus-visible {
        outline: 2px solid ${primary};
        outline-offset: 3px;
      }
      .nova-launcher-icon {
        width: 24px;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.2s ease;
      }
      .nova-launcher-icon svg {
        width: 100%;
        height: 100%;
      }

      /* Desktop Chat Panel */
      .nova-chat-window {
        width: 390px;
        max-width: calc(100vw - 32px);
        height: 600px;
        max-height: min(600px, calc(100vh - 100px));
        margin-bottom: 14px;
        background: ${colors.windowBg};
        color: ${colors.headerTitle};
        border: 1px solid ${colors.headerBorder};
        border-radius: 16px;
        box-shadow: 0 20px 40px -8px rgba(15, 23, 42, 0.16), 0 8px 16px -4px rgba(15, 23, 42, 0.06);
        display: ${isChatOpen ? 'flex' : 'none'};
        flex-direction: column;
        overflow: hidden;
        animation: novaSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes novaSlideUp {
        from { opacity: 0; transform: translateY(14px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      /* Header */
      .nova-header {
        padding: 12px 16px;
        background: ${colors.headerBg};
        border-bottom: 1px solid ${colors.headerBorder};
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
      }
      .nova-header-info {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .nova-header-avatar {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: ${colors.avatarBg};
        border: 1px solid ${colors.avatarBorder};
        color: ${colors.avatarIcon};
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .nova-header-avatar svg {
        width: 18px;
        height: 18px;
      }
      .nova-header-text {
        min-width: 0;
      }
      .nova-header-text h3 {
        font-size: 13.5px;
        font-weight: 600;
        color: ${colors.headerTitle};
        letter-spacing: -0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .nova-header-status {
        font-size: 11px;
        color: ${colors.headerSub};
        display: flex;
        align-items: center;
        gap: 5px;
        margin-top: 1px;
      }
      .nova-status-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10B981;
        box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.2);
      }
      .nova-header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .nova-action-btn {
        width: 28px;
        height: 28px;
        background: transparent;
        border: none;
        color: ${colors.headerActionColor};
        border-radius: 6px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background-color 0.15s, color 0.15s;
      }
      .nova-action-btn:hover {
        background-color: ${colors.headerActionHover};
        color: ${colors.headerActionActiveColor};
      }
      .nova-action-btn:focus-visible {
        outline: 2px solid ${primary};
      }

      /* Error Banner */
      .nova-error-banner {
        padding: 8px 14px;
        background: ${colors.errorBg};
        border-bottom: 1px solid ${colors.errorBorder};
        color: ${colors.errorText};
        font-size: 11.5px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-shrink: 0;
      }
      .nova-error-banner-text {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .nova-error-retry-btn {
        background: transparent;
        border: 1px solid currentColor;
        color: inherit;
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 4px;
        cursor: pointer;
        flex-shrink: 0;
      }
      .nova-error-retry-btn:hover {
        background: rgba(220, 38, 38, 0.1);
      }

      /* Conversation History Area */
      .nova-messages {
        flex: 1;
        padding: 16px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
        background: ${colors.messagesBg};
        scrollbar-width: thin;
        scrollbar-color: ${colors.scrollbarThumb} transparent;
      }
      .nova-messages::-webkit-scrollbar {
        width: 6px;
      }
      .nova-messages::-webkit-scrollbar-thumb {
        background: ${colors.scrollbarThumb};
        border-radius: 3px;
      }

      /* Message Bubbles */
      .nova-bubble-wrapper {
        display: flex;
        flex-direction: column;
        max-width: 84%;
      }
      .nova-bubble-wrapper.user {
        align-self: flex-end;
        align-items: flex-end;
      }
      .nova-bubble-wrapper.assistant {
        align-self: flex-start;
        align-items: flex-start;
      }
      .nova-bubble {
        padding: 9px 13px;
        font-size: 13px;
        line-height: 1.5;
        border-radius: 14px;
        word-break: break-word;
        overflow-wrap: break-word;
      }
      .nova-bubble p {
        margin: 0;
      }
      .nova-bubble p + p {
        margin-top: 6px;
      }
      .nova-bubble code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        background: rgba(0, 0, 0, 0.06);
        padding: 1px 4px;
        border-radius: 4px;
      }
      .nova-bubble-user {
        background: ${colors.userBubbleBg};
        color: ${colors.userBubbleText};
        border-bottom-right-radius: 4px;
      }
      .nova-bubble-assistant {
        background: ${colors.asstBubbleBg};
        color: ${colors.asstBubbleText};
        border: 1px solid ${colors.asstBubbleBorder};
        border-bottom-left-radius: 4px;
      }
      .nova-message-time {
        font-size: 10px;
        color: ${colors.headerSub};
        margin-top: 3px;
        padding: 0 4px;
      }

      /* Subtle Typing Indicator */
      .nova-typing {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 8px 12px;
        border-radius: 12px;
        align-self: flex-start;
        background: ${colors.asstBubbleBg};
        border: 1px solid ${colors.asstBubbleBorder};
      }
      .nova-typing-dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: ${primary};
        opacity: 0.6;
        animation: novaBounce 1.2s infinite ease-in-out;
      }
      .nova-typing-dot:nth-child(2) { animation-delay: 0.18s; }
      .nova-typing-dot:nth-child(3) { animation-delay: 0.36s; }
      @keyframes novaBounce {
        0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
        40% { transform: translateY(-4px); opacity: 1; }
      }

      /* Empty State */
      .nova-empty-state {
        margin: auto;
        text-align: center;
        padding: 24px;
        color: ${colors.headerSub};
      }
      .nova-empty-state svg {
        width: 32px;
        height: 32px;
        margin-bottom: 8px;
        opacity: 0.4;
      }
      .nova-empty-state p {
        font-size: 12.5px;
      }

      /* Message Composer */
      .nova-composer {
        padding: 10px 14px 12px 14px;
        background: ${colors.composerBg};
        border-top: 1px solid ${colors.composerBorder};
        flex-shrink: 0;
      }
      .nova-composer-form {
        display: flex;
        align-items: flex-end;
        gap: 8px;
      }
      .nova-textarea {
        flex: 1;
        min-height: 38px;
        max-height: 100px;
        padding: 8px 12px;
        background: ${colors.inputBg};
        color: ${colors.inputText};
        border: 1px solid ${colors.inputBorder};
        border-radius: 12px;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.4;
        resize: none;
        outline: none;
        transition: border-color 0.15s, box-shadow 0.15s;
      }
      .nova-textarea::placeholder {
        color: ${colors.inputPlaceholder};
      }
      .nova-textarea:focus {
        border-color: ${primary};
        box-shadow: 0 0 0 3px ${isDark ? 'rgba(109, 40, 217, 0.25)' : 'rgba(109, 40, 217, 0.12)'};
      }
      .nova-textarea:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .nova-send-btn {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: ${primary};
        color: #ffffff;
        border: none;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: opacity 0.15s, transform 0.15s;
      }
      .nova-send-btn:hover:not(:disabled) {
        opacity: 0.92;
        transform: scale(1.02);
      }
      .nova-send-btn:focus-visible {
        outline: 2px solid ${primary};
        outline-offset: 2px;
      }
      .nova-send-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .nova-send-btn svg {
        width: 16px;
        height: 16px;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      /* Powered by Meridian Nova Footer */
      .nova-footer {
        padding: 6px 14px 8px 14px;
        background: ${colors.footerBg};
        border-top: 1px solid ${colors.footerBorder};
        text-align: center;
        font-size: 10.5px;
        color: ${colors.footerText};
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .nova-footer-brand {
        font-weight: 600;
        color: ${colors.footerBrand};
      }
      .nova-footer-icon {
        width: 12px;
        height: 12px;
        display: inline-flex;
        color: ${primary};
      }
      .nova-footer-icon svg {
        width: 100%;
        height: 100%;
      }
    `;

    // Render message bubbles
    const messagesHtml = messages.length > 0
      ? messages
          .map(
            (m) => `
            <div class="nova-bubble-wrapper ${m.role}">
              <div class="nova-bubble nova-bubble-${m.role}">
                <p>${formatMessageText(m.text)}</p>
              </div>
              <span class="nova-message-time">${escapeHtml(m.time)}</span>
            </div>
          `
          )
          .join('')
      : `
        <div class="nova-empty-state">
          ${MERIDIAN_MARK_SVG}
          <p>Send a message to start chatting with Nova.</p>
        </div>
      `;

    // Render typing indicator
    const typingHtml = isSending
      ? `
      <div class="nova-bubble-wrapper assistant">
        <div class="nova-typing" aria-label="Nova is typing">
          <div class="nova-typing-dot"></div>
          <div class="nova-typing-dot"></div>
          <div class="nova-typing-dot"></div>
        </div>
      </div>
    `
      : '';

    // Render error banner if any
    const errorBannerHtml = currentError
      ? `
      <div class="nova-error-banner" role="alert">
        <div class="nova-error-banner-text">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
          <span>${escapeHtml(currentError)}</span>
        </div>
        ${lastFailedPrompt ? '<button class="nova-error-retry-btn" id="nova-retry-btn">Retry</button>' : ''}
      </div>
    `
      : '';

    shadow.innerHTML = `
      <style>${styles}</style>
      <div class="nova-widget-container">
        <!-- Desktop Chat Window -->
        <div class="nova-chat-window" id="nova-chat-window" role="dialog" aria-modal="false" aria-label="${escapeHtml(config.agentTitle)}">
          
          <!-- Header -->
          <div class="nova-header">
            <div class="nova-header-info">
              <div class="nova-header-avatar" aria-hidden="true">
                ${MERIDIAN_MARK_SVG}
              </div>
              <div class="nova-header-text">
                <h3>${escapeHtml(config.agentTitle)}</h3>
                <div class="nova-header-status">
                  <span class="nova-status-dot" aria-hidden="true"></span>
                  <span>Online · Meridian Nova</span>
                </div>
              </div>
            </div>
            <div class="nova-header-actions">
              <button class="nova-action-btn" id="nova-minimize-btn" title="Minimize chat" aria-label="Minimize chat">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </button>
              <button class="nova-action-btn" id="nova-close-btn" title="Close chat" aria-label="Close chat">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
          </div>

          <!-- Error Alert Banner -->
          ${errorBannerHtml}

          <!-- Scrollable Messages Area -->
          <div class="nova-messages" id="nova-messages-container" aria-live="polite">
            ${messagesHtml}
            ${typingHtml}
          </div>

          <!-- Message Composer Area -->
          <div class="nova-composer">
            <form class="nova-composer-form" id="nova-input-form">
              <textarea 
                class="nova-textarea" 
                id="nova-textarea" 
                placeholder="${escapeHtml(config.placeholderText)}" 
                rows="1"
                aria-label="Message input"
                ${isSending ? 'disabled' : ''}
              ></textarea>
              <button 
                class="nova-send-btn" 
                type="submit" 
                id="nova-send-btn" 
                aria-label="Send message"
                ${isSending ? 'disabled' : ''}
              >
                <svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
              </button>
            </form>
          </div>

          <!-- Conditional Powered by Meridian Nova Footer -->
          ${
            config.showPoweredBy
              ? `
            <div class="nova-footer">
              <span class="nova-footer-icon" aria-hidden="true">${MERIDIAN_MARK_SVG}</span>
              <span>Powered by <strong class="nova-footer-brand">Meridian Nova</strong></span>
            </div>
          `
              : ''
          }
        </div>

        <!-- Floating Launcher Button -->
        <button 
          class="nova-launcher-btn" 
          id="nova-launcher-btn" 
          role="button"
          aria-label="${isChatOpen ? 'Close Meridian Nova chat' : 'Open Meridian Nova chat'}"
          aria-expanded="${isChatOpen}"
        >
          <div class="nova-launcher-icon">
            ${
              isChatOpen
                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'
                : MERIDIAN_MARK_SVG
            }
          </div>
        </button>
      </div>
    `;

    // 6. Bind Interactive Events
    const launcher = shadow.getElementById('nova-launcher-btn');
    if (launcher) {
      launcher.addEventListener('click', () => {
        isChatOpen = !isChatOpen;
        if (isChatOpen && isTokenConfigured && !visitorSessionToken) {
          ensureSession().catch(() => {});
        }
        render();
        if (isChatOpen) {
          setTimeout(() => {
            const ta = shadow.getElementById('nova-textarea');
            if (ta) ta.focus();
          }, 50);
        }
      });
    }

    const closeBtn = shadow.getElementById('nova-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        isChatOpen = false;
        render();
      });
    }

    const minimizeBtn = shadow.getElementById('nova-minimize-btn');
    if (minimizeBtn) {
      minimizeBtn.addEventListener('click', () => {
        isChatOpen = false;
        render();
      });
    }

    const retryBtn = shadow.getElementById('nova-retry-btn');
    if (retryBtn && lastFailedPrompt) {
      retryBtn.addEventListener('click', () => {
        const promptToRetry = lastFailedPrompt;
        currentError = null;
        lastFailedPrompt = null;
        sendMessage(promptToRetry);
      });
    }

    const form = shadow.getElementById('nova-input-form');
    const textarea = shadow.getElementById('nova-textarea');
    if (form && textarea) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = textarea.value;
        textarea.value = '';
        sendMessage(text);
      });

      // Enter to send, Shift+Enter for newline
      textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const text = textarea.value;
          textarea.value = '';
          sendMessage(text);
        }
      });
    }

    // Auto-scroll messages to bottom
    const container = shadow.getElementById('nova-messages-container');
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }

  // Initial load: render synchronously then fetch profile if token configured
  function start() {
    render();
    if (isTokenConfigured) {
      fetchProfile();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
