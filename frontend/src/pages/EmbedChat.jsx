import React, { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Send, Bot, Sparkles, RefreshCw, AlertCircle, ShieldCheck, CheckCircle2 } from 'lucide-react';
import MarkdownMessage from '../components/MarkdownMessage';
import {
  apiGetPublicProfile,
  apiCreateVisitorSession,
  apiExecutePublicRun,
  classifyPublicError,
} from '../services/publishing.service';

export default function EmbedChat() {
  const { publishToken: pathToken } = useParams();
  const [searchParams] = useSearchParams();

  // Active token in memory (from postMessage, path param, or null)
  const [activeToken, setActiveToken] = useState(() => pathToken || null);

  // Styling state initialized from searchParams or defaults; updated by public profile
  const [title, setTitle] = useState(() => searchParams.get('title') || 'Nova Assistant');
  const [primaryColor, setPrimaryColor] = useState(() => {
    const raw = searchParams.get('color') || '6D28D9';
    return raw.startsWith('#') ? raw : `#${raw}`;
  });
  const [theme, setTheme] = useState(() => searchParams.get('theme') || 'light');
  const [greeting, setGreeting] = useState(() => searchParams.get('greeting') || 'Hello! How can I assist you today?');
  const [placeholder, setPlaceholder] = useState('Ask a question or type a command…');
  const [showPoweredBy, setShowPoweredBy] = useState(true);

  // Live session credentials in memory ONLY
  const [sessionToken, setSessionToken] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const isDark = theme === 'dark';

  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef(null);

  // Listen for secure postMessage token handshakes from host window
  useEffect(() => {
    const handleMessage = (e) => {
      if (e.data && e.data.type === 'SET_TOKEN' && typeof e.data.token === 'string') {
        setActiveToken(e.data.token.trim());
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Initialize profile and session when activeToken changes
  useEffect(() => {
    let mounted = true;

    async function initLiveAgent() {
      if (!activeToken) {
        setIsLiveConnected(false);
        setMessages([
          {
            id: 1,
            sender: 'ai',
            text: greeting,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return;
      }

      // Check if this is a draft/preview token
      if (activeToken.startsWith('draft_')) {
        setIsLiveConnected(false);
        setMessages([
          {
            id: 1,
            sender: 'ai',
            text: greeting,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return;
      }

      // Live token (pub_live_...): fetch profile and create visitor session
      try {
        setErrorMessage(null);
        // 1. Fetch public profile with X-Publication-Token header
        const profile = await apiGetPublicProfile(activeToken);
        if (!mounted) return;

        setTitle(profile.agent_title || title);
        setPrimaryColor(profile.primary_color || primaryColor);
        setTheme(profile.theme || theme);
        setGreeting(profile.greeting_message || greeting);
        setPlaceholder(profile.placeholder_text || placeholder);
        setShowPoweredBy(profile.show_powered_by !== false);

        // 2. Create anonymous visitor session
        const sess = await apiCreateVisitorSession(activeToken, window.location.origin);
        if (!mounted) return;

        setSessionToken(sess.session_token);
        setThreadId(sess.thread_id);
        setIsLiveConnected(true);

        setMessages([
          {
            id: 1,
            sender: 'ai',
            text: profile.greeting_message || greeting,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } catch (err) {
        if (!mounted) return;
        const classified = classifyPublicError(err.status, err.message);
        setErrorMessage(classified);
        setIsLiveConnected(false);
      }
    }

    initLiveAgent();

    return () => {
      mounted = false;
    };
  }, [activeToken]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  const handleSend = async () => {
    const text = inputValue.trim();
    if (!text || isTyping) return;

    const userMsg = {
      id: Date.now(),
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setIsTyping(true);
    setErrorMessage(null);

    // Live backend execution
    if (isLiveConnected && sessionToken) {
      try {
        const result = await apiExecutePublicRun(sessionToken, text, threadId);
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 1,
            sender: 'ai',
            text: result.response || 'I am ready to help. Please ask your question.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } catch (err) {
        if (err.status === 401) {
          // Session expired: recreate session and prompt retry
          try {
            const freshSess = await apiCreateVisitorSession(activeToken, window.location.origin);
            setSessionToken(freshSess.session_token);
            setThreadId(freshSess.thread_id);
            setErrorMessage('Your session was refreshed. Please resend your message.');
          } catch (createErr) {
            setErrorMessage(classifyPublicError(createErr.status, createErr.message));
          }
        } else {
          setErrorMessage(classifyPublicError(err.status, err.message));
        }
      } finally {
        setIsTyping(false);
      }
      return;
    }

    // Simulated preview fallback
    setTimeout(() => {
      let replyText = `Thanks for testing **${title}**! In this preview, live backend agent orchestration is simulated.`;
      if (text.toLowerCase().includes('hello') || text.toLowerCase().includes('hi')) {
        replyText = `Hello! I am **${title}**, ready to assist your visitors once live publishing is activated.`;
      } else if (text.toLowerCase().includes('help') || text.toLowerCase().includes('what can you do')) {
        replyText = `As **${title}**, I can be configured with autonomous reasoning, custom instructions, and governed MCP tools.`;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: 'ai',
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      setIsTyping(false);
    }, 600);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleReset = () => {
    setMessages([
      {
        id: Date.now(),
        sender: 'ai',
        text: greeting,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setErrorMessage(null);
  };

  return (
    <div
      className={`flex flex-col h-screen w-screen overflow-hidden font-sans select-none transition-colors duration-200 ${
        isDark ? 'ink bg-slate-900 text-slate-100' : 'paper bg-white text-slate-900'
      }`}
      style={{ '--primary-accent': primaryColor }}
    >
      {/* ─── PREVIEW DISCLAIMER (SHOWN ONLY IN SIMULATION / DRAFT MODE) ─── */}
      {!isLiveConnected && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
          <div className="flex items-center gap-1.5 truncate">
            <AlertCircle size={13} className="shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="font-bold uppercase tracking-wider text-[10px]">Preview Mode</span>
            <span className="hidden sm:inline text-amber-800/80 dark:text-amber-300/80 truncate">
              — Simulated interaction · Live public API not connected
            </span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1 text-[10px] font-semibold text-amber-800 dark:text-amber-200 hover:underline shrink-0 ml-2 cursor-pointer"
            title="Reset sample chat"
          >
            <RefreshCw size={11} /> Reset
          </button>
        </div>
      )}

      {/* ─── LIVE ERROR BANNER ────────────────────────────────────── */}
      {errorMessage && (
        <div className="bg-rose-500/10 border-b border-rose-500/20 px-4 py-2 flex items-center justify-between text-xs font-medium text-rose-700 dark:text-rose-300 shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-xs font-bold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ─── CHAT HEADER ────────────────────────────────────────── */}
      <div
        className={`px-4 py-3.5 flex items-center justify-between border-b shrink-0 transition-colors ${
          isDark ? 'border-slate-800 bg-slate-900/90' : 'border-slate-100 bg-white'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-xs shrink-0"
            style={{ backgroundColor: primaryColor }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 48 46" fill="currentColor" className="w-4 h-4" xmlns="http://www.w3.org/2000/svg">
              <path d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate leading-tight tracking-tight text-slate-900 dark:text-slate-100">{title}</h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`w-1.5 h-1.5 rounded-full ${isLiveConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
              <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {isLiveConnected ? 'Online · Meridian Nova' : 'Offline Preview'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
            style={{
              borderColor: `${primaryColor}40`,
              backgroundColor: `${primaryColor}15`,
              color: primaryColor,
            }}
          >
            {isLiveConnected ? 'Live' : 'Preview'}
          </span>
        </div>
      </div>

      {/* ─── CHAT MESSAGES ──────────────────────────────────────── */}
      <div className={`flex-1 overflow-y-auto p-4 space-y-3.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50/50'}`}>
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                msg.sender === 'user'
                  ? 'text-white'
                  : isDark
                  ? 'bg-violet-950/30 text-slate-100 border border-violet-900/50'
                  : 'bg-violet-50/80 text-slate-900 border border-violet-100'
              }`}
              style={msg.sender === 'user' ? { backgroundColor: primaryColor } : {}}
            >
              {msg.sender === 'user' ? (
                <p className="whitespace-pre-wrap">{msg.text}</p>
              ) : (
                <MarkdownMessage content={msg.text} />
              )}
            </div>
            <span className={`text-[10px] mt-1 px-1 font-medium ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              {msg.timestamp}
            </span>
          </div>
        ))}

        {isTyping && (
          <div className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 max-w-[80px] shadow-2xs">
            <div className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ backgroundColor: primaryColor }}></div>
            <div className="w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:0.2s]" style={{ backgroundColor: primaryColor }}></div>
            <div className="w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:0.4s]" style={{ backgroundColor: primaryColor }}></div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ─── INPUT FORM ─────────────────────────────────────────── */}
      <div
        className={`p-3 border-t shrink-0 transition-colors ${
          isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-100 bg-white'
        }`}
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={isTyping}
            className={`flex-1 text-xs px-3.5 py-2.5 rounded-xl border outline-none transition-all ${
              isDark
                ? 'bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-slate-500'
                : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-slate-400'
            }`}
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!inputValue.trim() || isTyping}
            className="p-2.5 rounded-xl text-white shadow-xs transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            style={{ backgroundColor: primaryColor }}
            title="Send Message"
          >
            <Send size={15} />
          </button>
        </div>

        {showPoweredBy && (
          <div className="mt-2 text-center text-[10px] text-slate-400 dark:text-slate-500">
            Powered by <strong className="font-semibold text-slate-600 dark:text-slate-300">Meridian Nova</strong>
          </div>
        )}
      </div>
    </div>
  );
}
