import React, { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  Send, User, Paperclip, Plus, Activity, X, 
  CheckCircle2, Clock, ChevronLeft, ChevronRight, BrainCircuit, Settings,
  Sparkles, ShieldCheck, Zap, ArrowRightLeft, Search, LayoutGrid, GitBranch,
  FileStack, ScrollText, Trash2, AlertTriangle, ArrowDown, BarChart3, Plug,
  Download, Loader2, ChevronDown, Globe, PanelLeft,
} from 'lucide-react';
import { useAgent } from '../context/AgentContext';
import {
  apiRunAgent,
  apiUploadFile,
  apiGetAgentFile,
  apiGetAgentConfig,
  apiUpdateAgentConfig,
  getTraceWebSocketUrl,
  apiExportAgentExe,
  apiSubmitToolApproval,
  apiGetToolExecution,
  apiResumeToolExecution,
} from '../services/api';
import Button from '../components/Button';
import Badge from '../components/Badge';
import CollaborationTimeline from '../components/CollaborationTimeline';
import LiveMissionTrace from '../components/LiveMissionTrace';
import { applyLiveTraceEvent, initialLiveTrace, finalizeLiveTrace } from '../utils/liveTraceModel';
import MarkdownMessage from '../components/MarkdownMessage';
import CopyButton from '../components/CopyButton';
import MissionKpis from '../components/chat/MissionKpis';
import ThemeToggle from '../components/ThemeToggle';
import ScrollRow from '../components/ScrollRow';
import AgentDNAEditor from '../components/AgentDNAEditor';
import CollaborationFlowCanvas from '../components/CollaborationFlowCanvas';
import { formatAgentToolOutputForMarkdown } from '../utils/formatAgentToolOutput';
import { normalizeMessageAttachments } from '../utils/attachmentUtils';
import { DESKTOP_AGENT_ID, IS_DESKTOP_AGENT } from '../utils/desktopAgent';
import DataCollectorArtifacts from '../components/DataCollectorArtifacts';
import ToolApprovalCard from '../components/chat/ToolApprovalCard';
import PlanApprovalCard from '../components/chat/PlanApprovalCard';
import { SkeletonMessage, SkeletonConversationItem, SkeletonChatWorkspace } from '../components/skeleton';
import ComposerMenu from '../components/ComposerMenu';
import { isPlanApprovalMessage, getPlanDecisionFromHistory } from '../utils/planApprovalUtils';
import PublishAgentModal from '../components/PublishAgentModal';
import { useFileQuota } from '../hooks/useFileQuota';
import {
  MAX_FILES_PER_CHAT,
  QUOTA_EXHAUSTED_MESSAGE,
  CHAT_LIMIT_REACHED_MESSAGE,
  countUniqueChatFiles,
  formatBatchUploadErrors,
  getUploadErrorMessage,
} from '../utils/fileQuotaUtils';

function formatElapsed(ms) {
  if (ms == null || ms < 0) return '—';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':');
}

export default function Chat({ forcedAgentId = null }) {
  const { agentId } = useParams();
  const navigate = useNavigate();
  const {
    agents,
    chats,
    activities,
    agentRuns,
    setAgentRun,
    loading,
    addMessage,
    addActivity,
    clearActivities,
    loadChatHistory,
    fetchAgents,
    subAgentHistories,
    syncIntelligence,
    clearAgentHistory,
  } = useAgent();
  
  const [input, setInput] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [showAllTools, setShowAllTools] = useState(false);
  const [editedConfig, setEditedConfig] = useState(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSaveError, setConfigSaveError] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [lastRunTokens, setLastRunTokens] = useState(0);
  const [cumulativeTokens, setCumulativeTokens] = useState(0);
  const [threadId, setThreadId] = useState(null);
  const [agentChatId, setAgentChatId] = useState(null);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const { isDailyQuotaExhausted } = useFileQuota();
  /** Live WebSocket-driven crew highlights during /agents/run */
  const [liveMission, setLiveMission] = useState(null);
  /** Accumulated step-wise trace for sidebar Mission Trace (same shape as post-turn recap) */
  const [liveTrace, setLiveTrace] = useState(null);
  /** Right System Trace + activity panel — collapsible to give chat full width */
  const [tracePanelOpen, setTracePanelOpen] = useState(false);
  /** Dashboard workspace: collaboration canvas vs chat-focused views */
  const [workspaceTab, setWorkspaceTab] = useState('timeline');
  const [agentSearch, setAgentSearch] = useState('');
  const [agentsDrawer, setAgentsDrawer] = useState(false);
  const [missionClockStart, setMissionClockStart] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingKind, setExportingKind] = useState(null);
  const [publishModalOpen, setPublishModalOpen] = useState(false);

  // ── NEW: Sub-Agent Command State ──
  const [activeTab, setActiveTab] = useState('Overview'); // 'Overview' or specific Agent Role
  const [handoffs, setHandoffs] = useState([]);

  // The agent list omits crew roles and tools, so they come from the config endpoint
  const [loadedConfig, setLoadedConfig] = useState(null);

  const endRef = useRef(null);
  const scrollRef = useRef(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [showMetrics, setShowMetrics] = useState(() => localStorage.getItem('nova_chat_metrics_v2') === 'shown');
  const fileInputRef = useRef(null);
  const composerRef = useRef(null);
  /** Cancels staged “Analyzing…” sidebar timers when a new send starts */
  const activityStageTimersRef = useRef([]);

  const effectiveAgentId = forcedAgentId || agentId;
  const activeAgent = agents.find(a => a.id === effectiveAgentId)
    || (IS_DESKTOP_AGENT ? agents.find(a => a.id === DESKTOP_AGENT_ID) : agents[0]);
  const activeChat = activeAgent ? (chats[activeAgent.id] || []) : [];
  const activeActivity = activeAgent ? (activities[activeAgent.id] || []) : [];
  const chatFileCount = countUniqueChatFiles(activeChat, uploadedFiles);
  const isChatLimitReached = chatFileCount >= MAX_FILES_PER_CHAT;
  const isAttachBlocked = isDailyQuotaExhausted || isChatLimitReached;
  const attachTitle = isDailyQuotaExhausted
    ? QUOTA_EXHAUSTED_MESSAGE
    : isChatLimitReached
      ? CHAT_LIMIT_REACHED_MESSAGE
      : 'Attach file';

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (showDetails) setShowDetails(false);
      else if (tracePanelOpen) setTracePanelOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showDetails, tracePanelOpen]);

  useEffect(() => {
    if (!effectiveAgentId && activeAgent) navigate(`/chat/${activeAgent.id}`, { replace: true });
  }, [effectiveAgentId, activeAgent, navigate]);

  useEffect(() => {
    if (activeAgent?.id) {
      setIsLoadingHistory(true);
      setUploadedFiles([]);
      setUploadError(null);
      setAgentChatId(null);
      loadChatHistory(activeAgent.id)
        .then((data) => {
          if (data?.threadId) setThreadId(data.threadId);
          if (data?.chatId) setAgentChatId(data.chatId);
          setCumulativeTokens(data?.totalTokens || 0);
          setLastRunTokens(0);
        })
        .finally(() => {
          setIsLoadingHistory(false);
        });
      syncIntelligence(activeAgent.id);
    }
  }, [activeAgent?.id, loadChatHistory, syncIntelligence]);

  useEffect(() => {
    setMissionClockStart(null);
    setWorkspaceTab('timeline');
  }, [activeAgent?.id]);

  useEffect(() => {
    // A new chat starts at the top so the welcome screen is not cut off
    if (activeChat.length <= 1) scrollRef.current?.scrollTo({ top: 0 });
    else {
      // A finished agent reply is read from its first line; everything else follows the bottom
      const last = activeChat[activeChat.length - 1];
      const lastEl = scrollRef.current?.querySelector('[data-last-msg="true"]');
      if (last?.sender === 'ai' && !isProcessing && lastEl) lastEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    setAwayFromLatest(false);
  }, [activeChat.length, workspaceTab, isLoadingHistory]);

  useEffect(() => {
    localStorage.setItem('nova_chat_metrics_v2', showMetrics ? 'shown' : 'hidden');
  }, [showMetrics]);

  // Reloads when the settings editor closes, so saved changes show up in the metrics
  useEffect(() => {
    const id = activeAgent?.id;
    if (!id || showDetails) return undefined;
    let cancelled = false;
    apiGetAgentConfig(id)
      .then((res) => {
        if (!cancelled) setLoadedConfig({ id, config: res?.config || res || {} });
      })
      .catch((err) => console.warn('Could not load agent crew details:', err?.message || err));
    return () => {
      cancelled = true;
    };
  }, [activeAgent?.id, showDetails]);

  // Grow the message box with its content
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    // Only show a scrollbar once the box has stopped growing
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [input, activeAgent?.id, isLoadingHistory]);

  const missionRunning =
    isProcessing || liveMission?.phase === 'running';

  // Publish run state so the sidebar can show it for every agent
  const prevRunningRef = useRef(false);
  const runAgentRef = useRef(null);
  useEffect(() => {
    if (missionRunning) {
      if (!runAgentRef.current && activeAgent?.id) runAgentRef.current = activeAgent.id;
      setAgentRun(runAgentRef.current, 'running');
      prevRunningRef.current = true;
    } else if (prevRunningRef.current) {
      prevRunningRef.current = false;
      setAgentRun(runAgentRef.current, 'done');
      runAgentRef.current = null;
    }
  }, [missionRunning, activeAgent?.id, setAgentRun]);

  useEffect(() => {
    if (!missionRunning) return undefined;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [missionRunning]);

  const buildHistory = () => {
    return activeChat.slice(-10).map(m => `${m.sender === 'user' ? 'User' : 'Agent'}: ${m.text}`).join('\n');
  };

  const handleOpenSettings = async () => {
    if (!activeAgent?.id) return;
    setIsLoadingConfig(true);
    setConfigSaveError(null);
    setShowDetails(true);

    try {
      const res = await apiGetAgentConfig(activeAgent.id);
      const serverConfig = res?.config || res || {};
      const blueprint = activeAgent._blueprint || {};

      const agentId = activeAgent.id || activeAgent.agent_id;
      let cachedFiles = [];
      try {
        const raw = localStorage.getItem(`meridian_agent_files_${agentId}`);
        if (raw) cachedFiles = JSON.parse(raw);
      } catch {}

      const rawFileIds = (
        serverConfig.attached_file_ids ||
        serverConfig.file_ids ||
        serverConfig.config?.file_ids ||
        blueprint.attached_file_ids ||
        blueprint.config?.file_ids ||
        activeAgent.attached_file_ids ||
        []
      );

      let rawAttachedFiles = (
        (cachedFiles.length > 0 ? cachedFiles : null) ||
        serverConfig.attached_files ||
        serverConfig.config?.attached_files ||
        blueprint.attached_files ||
        blueprint.config?.attached_files ||
        activeAgent.attached_files ||
        []
      );

      // Hydrate from GET /api/agents/files/{file_id} if only file IDs are present
      if (rawAttachedFiles.length === 0 && rawFileIds.length > 0) {
        try {
          const hydrated = await Promise.all(
            rawFileIds.map(async (fid) => {
              try {
                const fMeta = await apiGetAgentFile(fid);
                return {
                  file_id: fMeta.file_id || fid,
                  name: fMeta.filename || fid,
                  size: fMeta.size_bytes || 0,
                  content_type: fMeta.content_type || '',
                  index_status: fMeta.index_status || 'ready',
                };
              } catch {
                return { file_id: fid, name: fid, size: 0, index_status: 'ready' };
              }
            })
          );
          rawAttachedFiles = hydrated;
          try {
            localStorage.setItem(`meridian_agent_files_${agentId}`, JSON.stringify(hydrated));
          } catch {}
        } catch (e) {
          console.warn('Could not hydrate file metadata:', e);
        }
      }

      setEditedConfig({
        id: activeAgent.id,
        agent_id: activeAgent.agent_id,
        name: serverConfig.name || activeAgent.name || '',
        description: serverConfig.description || activeAgent.description || '',
        domain: serverConfig.domain || '',
        user_intent: serverConfig.user_intent || '',
        system_prompt: serverConfig.system_prompt || activeAgent.system_prompt || blueprint.system_prompt || '',
        crew_roles: Array.isArray(serverConfig.crew_roles) ? serverConfig.crew_roles : (blueprint.crew_roles || []),
        tools: Array.isArray(serverConfig.tools) ? serverConfig.tools : (activeAgent.tools || []),
        tool_refs: Array.isArray(serverConfig.tool_refs) ? serverConfig.tool_refs : (activeAgent.tool_refs || []),
        tool_governance: serverConfig.tool_governance || activeAgent.tool_governance || {},
        tool_metadata: serverConfig.tool_metadata || activeAgent.tool_metadata || [],
        executor_policy: serverConfig.executor_policy || blueprint.executor_policy || {},
        validator_config: serverConfig.validator_config || blueprint.validator_config || { checklist: [] },
        attached_files: rawAttachedFiles,
        attached_file_ids: rawFileIds,
      });
    } catch (err) {
      console.error('Failed to load agent configuration:', err);
      setConfigSaveError(err.message || 'Failed to load configuration');
      const blueprint = activeAgent._blueprint || {};

      const agentId = activeAgent.id || activeAgent.agent_id;
      let cachedFiles = [];
      try {
        const raw = localStorage.getItem(`meridian_agent_files_${agentId}`);
        if (raw) cachedFiles = JSON.parse(raw);
      } catch {}

      const fallbackFiles = (
        (cachedFiles.length > 0 ? cachedFiles : null) ||
        blueprint.attached_files ||
        blueprint.config?.attached_files ||
        activeAgent.attached_files ||
        []
      );

      setEditedConfig({
        id: activeAgent.id,
        agent_id: activeAgent.agent_id,
        name: activeAgent.name || '',
        description: activeAgent.description || '',
        domain: '',
        user_intent: '',
        system_prompt: activeAgent.system_prompt || blueprint.system_prompt || '',
        crew_roles: blueprint.crew_roles || activeAgent.crew_roles || [],
        tools: blueprint.tools || activeAgent.tools || [],
        tool_refs: activeAgent.tool_refs || [],
        tool_governance: activeAgent.tool_governance || {},
        tool_metadata: activeAgent.tool_metadata || [],
        executor_policy: blueprint.executor_policy || {},
        validator_config: blueprint.validator_config || { checklist: [] },
        attached_files: fallbackFiles,
        attached_file_ids: fallbackFiles.map(f => f.file_id).filter(Boolean),
      });
    } finally {
      setIsLoadingConfig(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!activeAgent?.id || !editedConfig || isSavingConfig) return;
    setIsSavingConfig(true);
    setConfigSaveError(null);
    try {
      await apiUpdateAgentConfig(activeAgent.id, editedConfig);
      if (editedConfig.attached_files) {
        activeAgent.attached_files = editedConfig.attached_files;
        activeAgent.attached_file_ids = editedConfig.attached_file_ids;
        try {
          localStorage.setItem(`meridian_agent_files_${activeAgent.id}`, JSON.stringify(editedConfig.attached_files));
          if (activeAgent.agent_id && activeAgent.agent_id !== activeAgent.id) {
            localStorage.setItem(`meridian_agent_files_${activeAgent.agent_id}`, JSON.stringify(editedConfig.attached_files));
          }
        } catch {}
      }
      await fetchAgents();
      setShowDetails(false);
    } catch (err) {
      console.error('Failed to update agent config:', err);
      setConfigSaveError(err.message || 'Failed to update agent config');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleExportExe = async () => {
    if (!activeAgent?.id || exportingKind) return;
    setExportMenuOpen(false);
    setExportingKind('exe');
    addActivity(activeAgent.id, {
      id: Date.now(),
      status: 'processing',
      text: 'Building downloadable agent app (.exe)…',
      timestamp: new Date().toISOString(),
    });
    try {
      await apiExportAgentExe(activeAgent.id);
      addActivity(activeAgent.id, {
        id: Date.now() + 1,
        status: 'success',
        text: 'Portable agent app downloaded (.exe)',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      addActivity(activeAgent.id, {
        id: Date.now() + 1,
        status: 'error',
        text: err.message || 'Portable app build failed',
        timestamp: new Date().toISOString(),
      });
    } finally {
      setExportingKind(null);
    }
  };

  const handleAttachClick = () => {
    if (isProcessing || isUploading) return;
    if (isDailyQuotaExhausted) {
      setUploadError(QUOTA_EXHAUSTED_MESSAGE);
      return;
    }
    if (isChatLimitReached) {
      setUploadError(CHAT_LIMIT_REACHED_MESSAGE);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (isDailyQuotaExhausted) {
      setUploadError(QUOTA_EXHAUSTED_MESSAGE);
      if (e.target) e.target.value = '';
      return;
    }
    if (isChatLimitReached) {
      setUploadError(CHAT_LIMIT_REACHED_MESSAGE);
      if (e.target) e.target.value = '';
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    addActivity(activeAgent.id, {
      id: Date.now() + Math.random(),
      status: 'processing',
      text: files.length === 1 ? `Uploading ${files[0].name}...` : `Uploading ${files.length} files...`,
      timestamp: new Date().toISOString(),
    });

    try {
      const result = await apiUploadFile(files, { threadId, chatId: agentChatId });
      const payload = result?.data && !result?.files ? result.data : result;

      if (Array.isArray(payload?.files) && payload.files.length > 0) {
        setUploadedFiles((prev) => [...prev, ...payload.files]);
        payload.files.forEach((f) => {
          addActivity(activeAgent.id, {
            id: Date.now() + Math.random(),
            status: 'success',
            text: `File uploaded: ${f.filename || 'Attachment'}`,
            timestamp: new Date().toISOString(),
          });
        });
      }

      if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
        const batchErrorMsg = formatBatchUploadErrors(payload);
        setUploadError(batchErrorMsg);
        payload.errors.forEach((err) => {
          addActivity(activeAgent.id, {
            id: Date.now() + Math.random(),
            status: 'error',
            text: `Upload error (${err.filename || 'file'}): ${err.detail || err.code || 'Upload failed'}`,
            timestamp: new Date().toISOString(),
          });
        });
      }
    } catch (err) {
      const msg = getUploadErrorMessage(err);
      setUploadError(msg);
      addActivity(activeAgent.id, {
        id: Date.now(),
        status: 'error',
        text: `Upload failed: ${msg}`,
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  const executeUserTurn = async (rawText, filesForThisMessage = []) => {
    if (!rawText?.trim() || !activeAgent || isProcessing) return;
    const userText = rawText.trim();
    const fileIdsToSend = (filesForThisMessage || [])
      .map(f => (typeof f === 'string' ? f : (f.file_id || f.id)))
      .filter(Boolean);

    setIsProcessing(true);
    setMissionClockStart(Date.now());
    setNowTick(Date.now());

    activityStageTimersRef.current.forEach(clearTimeout);
    activityStageTimersRef.current = [];
    clearActivities(activeAgent.id);

    const { cleanText: cleanUserText, attachments: normalizedUserAttachments } = normalizeMessageAttachments(
      userText,
      filesForThisMessage.length > 0 ? filesForThisMessage : null
    );

    addMessage(activeAgent.id, {
      id: Date.now(),
      sender: 'user',
      text: cleanUserText,
      timestamp: new Date().toISOString(),
      attachments: normalizedUserAttachments,
    });

    const isApprovalDecision = ['yes', 'approved', 'ok', 'go ahead', 'approve', 'confirm', 'proceed'].includes(cleanUserText.toLowerCase());
    const isRejectionDecision = ['no', 'reject', 'rejected', 'deny', 'stop', 'cancel'].includes(cleanUserText.toLowerCase());

    const stages = isApprovalDecision
      ? [
          { text: 'Submitting plan approval...', delay: 100 },
          { text: 'Resuming flight plan execution...', delay: 500 },
        ]
      : isRejectionDecision
      ? [
          { text: 'Submitting plan rejection...', delay: 100 },
          { text: 'Cancelling pending plan...', delay: 400 },
        ]
      : [
          { text: 'Analyzing instruction...', delay: 200 },
          { text: 'Planning workflow...', delay: 800 },
          { text: 'Executing sub-tasks...', delay: 1800 },
        ];

    stages.forEach((stage, i) => {
      const tid = setTimeout(() => {
        addActivity(activeAgent.id, { id: Date.now() + i, status: 'processing', text: stage.text, timestamp: new Date().toISOString() });
      }, stage.delay);
      activityStageTimersRef.current.push(tid);
    });

    const traceId = `trace_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    let traceWs = null;

    setLiveMission({
      phase: 'running',
      activeRole: null,
      completedRoles: [],
      handoff: null,
      taskPreview: '',
      planSteps: 0,
      pipelinePhase: null,
      pipelineLabel: '',
      sidebarHighlight: null,
    });
    setLiveTrace({ ...initialLiveTrace(), runPhase: 'running' });

    try {
      traceWs = await new Promise((resolve, reject) => {
        const url = getTraceWebSocketUrl(traceId);
        const ws = new WebSocket(url);
        const timer = setTimeout(() => {
          try {
            ws.close();
          } catch (_) {}
          reject(new Error('trace_ws_timeout'));
        }, 8000);
        ws.onopen = () => {
          clearTimeout(timer);
          try {
            ws.send('ping');
          } catch (_) {}
          resolve(ws);
        };
        ws.onerror = () => {
          clearTimeout(timer);
          reject(new Error('trace_ws_error'));
        };
      });

      traceWs.onmessage = (ev) => {
        let d;
        try {
          d = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!d?.event) return;
        setLiveTrace((prev) => applyLiveTraceEvent(prev, d));
        setLiveMission((prev) => {
          const base = { ...(prev || {}), phase: 'running' };
          switch (d.event) {
            case 'planning_start':
              return {
                ...base,
                pipelinePhase: 'planning',
                pipelineLabel: d.label || 'Architecting flight plan…',
                activeRole: null,
                sidebarHighlight: null,
              };
            case 'planning_complete':
              return {
                ...base,
                pipelinePhase: 'planning_done',
                pipelineLabel: d.label || '',
                planSteps: Number(d.step_count) || base.planSteps || 0,
              };
            case 'planning_failed':
              return {
                ...base,
                pipelinePhase: 'planning_done',
                pipelineLabel: d.label || 'Planning encountered an issue',
              };
            case 'compiling_start':
              return {
                ...base,
                pipelinePhase: 'compiling',
                pipelineLabel: d.label || 'Compiling execution protocol…',
                activeRole: null,
              };
            case 'compiling_complete':
              return {
                ...base,
                pipelinePhase: 'compiling_done',
                pipelineLabel: d.label || '',
              };
            case 'validating_start':
              return {
                ...base,
                pipelinePhase: 'validating',
                pipelineLabel: d.label || 'Quality audit…',
                activeRole: null,
                sidebarHighlight: '_audit',
              };
            case 'validating_complete':
              return {
                ...base,
                pipelinePhase: 'validating_done',
                sidebarHighlight: null,
              };
            case 'mission_start':
              return {
                ...base,
                planSteps: Number(d.plan_steps) || 0,
                pipelinePhase: null,
                pipelineLabel: '',
              };
            case 'crew_step_start':
              return {
                ...base,
                activeRole: d.role,
                taskPreview: d.task_preview || '',
                sidebarHighlight: d.role,
              };
            case 'crew_handoff':
              return {
                ...base,
                handoff: { from: d.from_role, to: d.to_role, at: Date.now() },
                activeRole: d.to_role,
                sidebarHighlight: d.to_role,
              };
            case 'crew_step_complete': {
              const cr = [...(base.completedRoles || [])];
              if (d.role && !cr.includes(d.role)) cr.push(d.role);
              return { ...base, completedRoles: cr };
            }
            case 'mission_complete':
              return { ...base, phase: 'done', activeRole: null, sidebarHighlight: null };
            default:
              return prev;
          }
        });
      };
    } catch (wsErr) {
      console.warn('Live crew trace unavailable:', wsErr?.message || wsErr);
    }

    try {
      const history = buildHistory();
      const result = await apiRunAgent(
        activeAgent.id,
        userText,
        history,
        threadId,
        traceId,
        fileIdsToSend,
        agentChatId
      );

      if (result.thread_id) setThreadId(result.thread_id);
      if (result.chat_id) setAgentChatId(result.chat_id);
      if (result.token_usage?.per_query?.total_tokens) {
        setLastRunTokens(result.token_usage.per_query.total_tokens);
      }
      if (result.token_usage?.cumulative_all_threads != null) {
        setCumulativeTokens(result.token_usage.cumulative_all_threads);
      } else if (result.token_usage?.cumulative?.total_tokens) {
        setCumulativeTokens(result.token_usage.cumulative.total_tokens);
      }

      if (result.hitl_pending) {
        const apiSteps = Array.isArray(result.flight_plan_steps) ? result.flight_plan_steps : [];
        setLiveTrace((prev) => ({
          ...(prev || { ...initialLiveTrace(), runPhase: 'running' }),
          runPhase: 'awaiting_approval',
          awaitingApproval: true,
          pipeline: null,
          approvalSummary: prev?.approvalSummary || '',
          planStepsHint:
            apiSteps.length > 0 ? apiSteps.length : (prev?.planStepsHint ?? 0),
          approvalPlanSteps: apiSteps.length > 0 ? apiSteps : (prev?.approvalPlanSteps || []),
        }));
      }

      const toolExecutionId =
        result.tool_execution_id ||
        result.data?.tool_execution_id ||
        result.metadata?.tool_execution_id ||
        null;

      addMessage(activeAgent.id, {
        id: Date.now() + 100,
        sender: 'ai',
        text: result.response,
        timestamp: new Date().toISOString(),
        trace_id: result.trace_id,
        collaboration: result.collaboration || null,
        artifacts: result.artifacts || null,
        tool_execution_id: toolExecutionId,
        hitl_pending: Boolean(result.hitl_pending),
        approval_type: result.approval_type || (result.hitl_pending && !toolExecutionId ? 'plan' : null),
        flight_plan_steps: Array.isArray(result.flight_plan_steps) ? result.flight_plan_steps : null,
      });
      addActivity(activeAgent.id, {
        id: Date.now() + 200,
        status: 'success',
        text: result.hitl_pending ? 'Approval required — review in chat to continue' : 'Task completed',
        timestamp: new Date().toISOString(),
      });
      setUploadedFiles([]);
      
      syncIntelligence(activeAgent.id).then(() => {
         if (result.agent_sequence && result.agent_sequence.length > 1) {
            const seq = result.agent_sequence;
            const uniqueSeq = [...new Set(seq)];
            if (uniqueSeq.length > 1) {
               const toast = {
                  id: Date.now(),
                  type: 'handoff',
                  text: `Mission Handoff: ${uniqueSeq.join(' → ')}`,
                  timestamp: new Date().toISOString()
               };
               setHandoffs(prev => [...prev, toast]);
               setTimeout(() => setHandoffs(prev => prev.filter(t => t.id !== toast.id)), 6000);
            }
         }
      });
      return result;
    } catch (err) {
      addMessage(activeAgent.id, { id: Date.now() + 100, sender: 'ai', text: `Error: ${err.message}`, timestamp: new Date().toISOString() });
      addActivity(activeAgent.id, { id: Date.now() + 200, status: 'error', text: `Failed: ${err.message}`, timestamp: new Date().toISOString() });
      throw err;
    } finally {
      try {
        if (traceWs && traceWs.readyState === WebSocket.OPEN) traceWs.close();
      } catch (_) {}
      setLiveMission((prev) =>
        prev && prev.phase !== 'idle' ? { ...prev, phase: 'done', activeRole: null, sidebarHighlight: null } : prev
      );
      setLiveTrace((prev) => (prev ? finalizeLiveTrace(prev) : prev));
      setIsProcessing(false);
    }
  };

  const handleSend = async () => {
    if (!input.trim() || !activeAgent || isProcessing || isUploading) return;
    const userText = input.trim();
    const filesForThisMessage = [...uploadedFiles];
    setInput('');
    setUploadedFiles([]);
    setUploadError(null);
    try {
      await executeUserTurn(userText, filesForThisMessage);
    } catch (_) {
      // Error handled inside executeUserTurn
    }
  };

  const handleApprovePlan = async () => {
    return await executeUserTurn('Yes');
  };

  const handleRejectPlan = async () => {
    return await executeUserTurn('No');
  };

  const handleApproveTool = async (executionId) => {
    if (!activeAgent || isProcessing) return;
    setIsProcessing(true);
    addActivity(activeAgent.id, {
      id: Date.now(),
      status: 'processing',
      text: 'Approving and resuming tool execution…',
      timestamp: new Date().toISOString(),
    });

    try {
      // A previous attempt may have recorded the approval but failed to resume;
      // re-submitting would 409, so only submit when still undecided.
      let alreadyApproved = false;
      try {
        const current = await apiGetToolExecution(executionId);
        alreadyApproved = String(current?.approval?.status || '').toLowerCase() === 'approved';
      } catch (_) { /* fall through to a normal approval submit */ }
      if (!alreadyApproved) {
        await apiSubmitToolApproval(executionId, 'approved');
      }
      const resumed = await apiResumeToolExecution(executionId);
      const nextPendingId = resumed.data?.hitl_pending ? (resumed.data?.tool_execution_id || null) : null;

      const responseText =
        resumed.response ||
        resumed.data?.response ||
        resumed.data?.message ||
        resumed.message ||
        'Tool execution resumed successfully.';

      addMessage(activeAgent.id, {
        id: Date.now() + 100,
        sender: 'ai',
        text: responseText,
        timestamp: new Date().toISOString(),
        artifacts: resumed.data?.artifacts || resumed.artifacts || null,
        collaboration: resumed.data?.collaboration || resumed.collaboration || null,
        tool_execution_id: nextPendingId,
        hitl_pending: Boolean(nextPendingId),
      });

      addActivity(activeAgent.id, {
        id: Date.now() + 200,
        status: 'success',
        text: 'Approved tool executed successfully',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Failed to resume tool execution:', err);
      addMessage(activeAgent.id, {
        id: Date.now() + 100,
        sender: 'ai',
        text: `Error executing approved tool: ${err.message}`,
        timestamp: new Date().toISOString(),
      });
      addActivity(activeAgent.id, {
        id: Date.now() + 200,
        status: 'error',
        text: `Resume failed: ${err.message}`,
        timestamp: new Date().toISOString(),
      });
      throw err;
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRejectTool = async (executionId, reason) => {
    if (!activeAgent || isProcessing) return;
    setIsProcessing(true);
    addActivity(activeAgent.id, {
      id: Date.now(),
      status: 'processing',
      text: 'Rejecting tool execution…',
      timestamp: new Date().toISOString(),
    });

    try {
      await apiSubmitToolApproval(executionId, 'rejected', reason);

      addMessage(activeAgent.id, {
        id: Date.now() + 100,
        sender: 'ai',
        text: `Tool execution was rejected${reason ? `: "${reason}"` : '.'}`,
        timestamp: new Date().toISOString(),
      });

      addActivity(activeAgent.id, {
        id: Date.now() + 200,
        status: 'error',
        text: 'Tool execution rejected by user',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Failed to reject tool execution:', err);
      addActivity(activeAgent.id, {
        id: Date.now() + 200,
        status: 'error',
        text: `Rejection failed: ${err.message}`,
        timestamp: new Date().toISOString(),
      });
      throw err;
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyDown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } };
  const formatTime = (iso) => {
    if (!iso || typeof iso !== 'string') return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  if (!activeAgent) {
    if (loading) {
      return <SkeletonChatWorkspace />;
    }
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-section-bg p-6 text-center">
        <div className="max-w-md p-8 bg-surface border border-border/60 rounded-3xl shadow-sm">
          <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-4 text-primary">
            <ShieldCheck size={32} />
          </div>
          <h2 className="text-xl font-bold text-text-primary mb-2">No custom agents found</h2>
          <p className="text-text-secondary mb-6 text-sm font-medium">You haven't created any custom agents yet. Deploy a new agent to start chatting in the workspace.</p>
          <Button onClick={() => navigate('/builder')} className="rounded-xl px-6">Deploy New Agent</Button>
        </div>
      </div>
    );
  }

  const agentConfig = loadedConfig?.id === activeAgent.id ? loadedConfig.config : null;
  const crewRoles =
    agentConfig?.crew_roles || activeAgent?._blueprint?.crew_roles || activeAgent?.crew_roles || [];
  const showScopeTabs = crewRoles.length > 0;

  const filteredAgents = agents.filter(
    (a) =>
      !agentSearch.trim() ||
      a.name.toLowerCase().includes(agentSearch.trim().toLowerCase())
  );
  // Sidebar status per agent: needs input (orange) > working (blinking green) > finished (blue)
  const STATUS_LABEL = { attention: 'Needs your input', running: 'Working', done: 'Finished' };
  const agentStatus = (id) => {
    const msgs = chats?.[id] || [];
    const last = msgs[msgs.length - 1];
    if (last && last.sender === 'ai' && (last.hitl_pending || last.tool_execution_id || isPlanApprovalMessage(last))) {
      return 'attention';
    }
    return agentRuns?.[id] || null;
  };

  const elapsedMs =
    missionClockStart != null ? Math.max(0, nowTick - missionClockStart) : null;
  const completedRolesCount = (liveMission?.completedRoles || []).length;
  const runningSpecialists =
    missionRunning &&
    liveMission?.activeRole &&
    !['planning', 'compiling', 'validating'].includes(liveMission?.pipelinePhase)
      ? 1
      : 0;
  const confidenceLabel =
    liveMission?.phase === 'done' ? '94%' : missionRunning ? '…' : '—';
  const missionIdLabel = threadId
    ? `M-${String(threadId).replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase()}`
    : '—';
  const traceProgressPct =
    liveMission?.phase === 'done'
      ? 100
      : crewRoles.length > 0
        ? Math.min(100, Math.round((completedRolesCount / crewRoles.length) * 100))
        : missionRunning
          ? 12
          : 0;

  const workspaceTabs = [
    { id: 'timeline', label: 'Chat', Icon: GitBranch },
    { id: 'flow', label: 'Collaboration flow', Icon: LayoutGrid },
  ];

  const starterPrompts = [
    'What can you help me with?',
    crewRoles.length > 0 ? 'Walk me through how your team would handle a task.' : 'Show me an example task you can complete.',
    'What information do you need from me to get started?',
  ];

  // The tool in use comes from whichever crew step the live trace marks active
  const activeStep = missionRunning
    ? (liveTrace?.crewSteps || []).find((step) => step.status === 'active')
    : null;
  const activeTool = activeStep?.tool && activeStep.tool !== 'none' ? activeStep.tool.replace(/_/g, ' ') : null;
  const assignedToolCount = new Set(
    [
      ...(agentConfig?.tools || activeAgent._blueprint?.tools || activeAgent.tools || []),
      ...crewRoles.flatMap((role) => role.assigned_tools || role.tools || []),
    ].map((tool) => (typeof tool === 'string' ? tool : tool?.name || tool?.capability_id))
      .filter(Boolean)
  ).size;

  // A conversation that holds only the automatic greeting still counts as new
  const isFreshChat =
    activeTab === 'Overview' &&
    (activeChat.length === 0 ||
      (activeChat.length === 1 &&
        activeChat[0].sender === 'ai' &&
        !activeChat[0].tool_execution_id &&
        !activeChat[0].hitl_pending &&
        !activeChat[0].collaboration &&
        !activeChat[0].artifacts &&
        !isPlanApprovalMessage(activeChat[0])));

  const messagesSection = (
    <>
      {isLoadingHistory ? (
        <div className="space-y-6 py-6 animate-in fade-in duration-300">
          <SkeletonMessage sender="user" />
          <SkeletonMessage sender="ai" />
          <SkeletonMessage sender="user" />
          <SkeletonMessage sender="ai" />
        </div>
      ) : isFreshChat ? (
        <div className="chat-welcome flex flex-col items-center justify-center py-4 text-center animate-in fade-in duration-500">
          <div className="orb orb-hero mb-5 mt-3 h-16 w-16">
            <Sparkles size={26} />
          </div>
          <p className="welcome-extra eyebrow mb-2">{activeAgent.capability || 'Agent'} · ready</p>
          <h2 className="mb-3 max-w-xl text-3xl tracking-tight sm:text-4xl">
            How can <span className="text-gradient">{activeAgent.name}</span> help?
          </h2>
          <p className="welcome-extra mx-auto mb-4 max-w-lg text-sm leading-relaxed text-text-secondary line-clamp-2">
            {activeAgent.purpose || 'Your agent is ready for its first instruction.'}
          </p>
          {crewRoles.length > 0 && (
            <div className="welcome-extra mb-5 flex max-w-lg flex-wrap justify-center gap-2">
              {crewRoles.map((item) => (
                <span key={item.role} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[11px] text-text-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                  {item.role}
                </span>
              ))}
            </div>
          )}
          <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-3">
            {starterPrompts.map((prompt, idx) => {
              const PromptIcon = [Zap, BrainCircuit, FileStack][idx % 3];
              return (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    setInput(prompt);
                    composerRef.current?.focus();
                  }}
                  className="group flex items-start gap-3 rounded-xl border border-border bg-surface p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md cursor-pointer"
                >
                  <PromptIcon size={16} className="mt-0.5 shrink-0 text-primary transition-colors group-hover:text-accent" />
                  <span className="text-xs leading-relaxed text-text-secondary group-hover:text-text-primary">{prompt}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
              {(activeTab === 'Overview' ? activeChat : (subAgentHistories[activeAgent.id]?.[activeTab] || [])).map((msg, i) => {
                const roleColors = ['text-blue-600', 'text-purple-600', 'text-emerald-600', 'text-amber-600', 'text-rose-600'];
                const roleIndex = activeTab === 'Overview' ? 0 : crewRoles.findIndex(r => r.role === activeTab) % roleColors.length;
                const roleColor = roleColors[roleIndex >= 0 ? roleIndex : 0];

                const isUserMsg = msg.sender === 'user';
                const { cleanText, attachments } = isUserMsg
                  ? normalizeMessageAttachments(msg.text, msg.attachments)
                  : { cleanText: msg.text, attachments: msg.attachments };

                return (
                  <div key={i} data-last-msg={activeTab === 'Overview' && i === activeChat.length - 1} className={`group scroll-mt-2 flex animate-in fade-in slide-in-from-bottom-2 duration-300 ${isUserMsg ? 'flex-row-reverse' : ''}`}>
                    <div className={`flex min-w-0 flex-col ${isUserMsg ? 'ml-auto items-end max-w-[85%]' : 'items-start w-full'}`}>
                      {activeTab !== 'Overview' && !isUserMsg && (
                        <div className="flex items-center gap-1.5 mb-1.5 px-2.5 py-0.5 bg-surface-subtle rounded-full border border-border">
                           <div className={`w-1.5 h-1.5 rounded-full bg-current ${roleColor}`}></div>
                           <span className={`text-[9px] font-bold uppercase tracking-wider ${roleColor}`}>{activeTab}</span>
                        </div>
                      )}
                      {!isUserMsg && msg.collaboration && activeTab === 'Overview' && (
                        <div className="w-full max-w-full mb-3">
                          <CollaborationTimeline
                            collaboration={msg.collaboration}
                            crewRoles={crewRoles}
                          />
                        </div>
                      )}
                      <div className={`text-[15px] leading-relaxed ${
                        isUserMsg ? 'msg-user' : 'msg-ai'
                      }`}>
                      {isUserMsg && Array.isArray(attachments) && attachments.length > 0 && (
                        <div className="mb-3 flex flex-wrap gap-2">
                          {attachments.map((att, attIdx) => {
                            const name = att.filename || (typeof att === 'string' ? att : 'Attachment');
                            const sizeStr = att.size_bytes
                              ? att.size_bytes > 1024 * 1024
                                ? `${(att.size_bytes / (1024 * 1024)).toFixed(1)} MB`
                                : `${(att.size_bytes / 1024).toFixed(0)} KB`
                              : null;
                            return (
                              <div
                                key={att.file_id || attIdx}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-xs font-medium text-text-primary border border-border backdrop-blur-xs"
                                title={att.file_id || name}
                              >
                                <Paperclip size={13} className="shrink-0 text-text-muted" />
                                <span className="truncate max-w-[220px]">{name}</span>
                                {sizeStr && (
                                  <span className="text-[10px] text-text-muted font-normal">({sizeStr})</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {(() => {
                        const isPlanMsg = isPlanApprovalMessage(msg);
                        const historicalDecision = isPlanMsg ? getPlanDecisionFromHistory(i, activeChat) : null;
                        const hasFollowingUser = Boolean(historicalDecision);

                        if (isPlanMsg) {
                          return (
                            <>
                              <PlanApprovalCard
                                planText={cleanText ? formatAgentToolOutputForMarkdown(cleanText) : ''}
                                flightPlanSteps={msg.flight_plan_steps || []}
                                initialDecision={historicalDecision}
                                showAnswerBadge={!hasFollowingUser}
                                onApprove={handleApprovePlan}
                                onReject={handleRejectPlan}
                                disabled={isProcessing}
                              />
                              {msg.artifacts && (
                                <DataCollectorArtifacts text={msg.text} artifacts={msg.artifacts} />
                              )}
                            </>
                          );
                        }

                        return (
                          <>
                            {cleanText && !(msg.sender === 'ai' && msg.tool_execution_id) ? (
                              <MarkdownMessage
                                content={isUserMsg ? cleanText : formatAgentToolOutputForMarkdown(cleanText)}
                              />
                            ) : null}
                            {msg.sender === 'ai' && (
                              <DataCollectorArtifacts text={msg.text} artifacts={msg.artifacts} />
                            )}
                            {msg.sender === 'ai' && msg.tool_execution_id && (
                              <ToolApprovalCard
                                executionId={msg.tool_execution_id}
                                question={cleanText ? formatAgentToolOutputForMarkdown(cleanText) : ''}
                                onApprove={handleApproveTool}
                                onReject={handleRejectTool}
                                disabled={isProcessing}
                              />
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className="msg-meta mt-1 flex items-center gap-3 px-1">
                      <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">{formatTime(msg.timestamp)}</span>
                      {msg.sender === 'ai' && cleanText && <CopyButton text={cleanText} />}
                      {msg.sender === 'ai' && msg.trace_id && (
                        <span className="text-[10px] font-semibold text-primary/60 uppercase tracking-wider flex items-center gap-1">
                          <ShieldCheck size={11} /> Verified Trace
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                );
              })}
              {isProcessing && (
                <div className="flex animate-in fade-in duration-300">
                  <div className="flex items-center gap-3 py-1" role="status">
                    <div className="flex gap-1.5">
                      <div className="w-2 h-2 bg-primary rounded-full animate-bounce"></div>
                      <div className="w-2 h-2 bg-secondary rounded-full animate-bounce [animation-delay:0.2s]"></div>
                      <div className="w-2 h-2 bg-accent rounded-full animate-bounce [animation-delay:0.4s]"></div>
                    </div>
                    <span className="text-xs font-semibold text-gradient animate-pulse">Nova is reasoning…</span>
                  </div>
                </div>
              )}
              <div ref={endRef} className="h-2" />
            </div>
      )}
    </>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-section-bg selection:bg-primary/10">
      {/* ─── LEFT SIDEBAR: FUNCTIONAL AGENTS ──────────────────────────────── */}
      {!IS_DESKTOP_AGENT && (
      <>
      {agentsDrawer && (
        <button type="button" aria-label="Close agents" onClick={() => setAgentsDrawer(false)} className="fixed inset-0 z-30 bg-black/50 lg:hidden cursor-pointer" />
      )}
      <div className={`glass-rail z-40 w-[272px] shrink-0 flex-col border-r border-border lg:z-20 lg:flex ${agentsDrawer ? 'fixed inset-y-0 left-0 flex shadow-2xl !bg-canvas' : 'hidden'} lg:static lg:!bg-transparent lg:shadow-none`}>
        <div className="flex h-[72px] items-center justify-between border-b border-border px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-xs">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Functional agents</h2>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="truncate text-sm font-bold tracking-tight text-text-primary">Workspace</span>
                <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-surface-muted px-2 text-[11px] font-semibold text-text-secondary border border-border">
                  {agents.length}
                </span>
              </div>
            </div>
          </div>
          <Link to="/dashboard" className="p-2 text-text-secondary hover:text-primary transition-all hover:bg-surface-subtle rounded-lg flex items-center gap-2 group shrink-0">
            <ChevronLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          </Link>
        </div>

        <div className="px-3 pb-2 pt-3">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              value={agentSearch}
              onChange={(e) => setAgentSearch(e.target.value)}
              placeholder="Search agents…"
              className="w-full rounded-xl border border-border bg-surface-subtle py-2.5 pl-9 pr-3 text-xs font-medium text-text-primary placeholder:text-text-muted outline-none focus:border-border-focus focus:bg-surface focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
        
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5 custom-scrollbar">
          {loading && agents.length === 0 ? (
            <div className="space-y-2 py-1">
              <SkeletonConversationItem />
              <SkeletonConversationItem />
              <SkeletonConversationItem />
              <SkeletonConversationItem />
            </div>
          ) : (
            filteredAgents.map(agent => {
              const status = agentStatus(agent.id);
              const isActive = agent.id === activeAgent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => {
                    setAgentsDrawer(false);
                    if (agentRuns?.[agent.id] === 'done') setAgentRun(agent.id, null);
                    navigate(`/chat/${agent.id}`);
                  }}
                  data-active={isActive}
                  title={status ? STATUS_LABEL[status] : agent.name}
                  className="nav-row group"
                >
                  <span className="min-w-0 flex-1 truncate text-left text-[13px]">{agent.name}</span>
                  {status && <span className={`status-dot status-${status}`} aria-label={STATUS_LABEL[status]} />}
                </button>
              );
            })
          )}
        </div>

        <div className="border-t border-border bg-surface-subtle/50 p-4">
          <button
            type="button"
            onClick={() => navigate('/builder')}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface py-2.5 text-xs font-semibold text-text-secondary shadow-xs transition-all hover:border-primary/40 hover:bg-primary-light hover:text-primary cursor-pointer"
          >
            <Plus size={16} /> New functional agent
          </button>
        </div>
      </div>
      </>
      )}

      {/* ─── MAIN CONTENT (elevated dashboard card) ──────────────────────────────── */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="chat-stage flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="glass z-10 shrink-0 border-b border-border px-3 pt-2 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {!IS_DESKTOP_AGENT && (
                <button type="button" onClick={() => setAgentsDrawer(true)} className="lg:hidden -ml-1 rounded-lg p-1.5 text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer" aria-label="Show agents" title="Show agents">
                  <PanelLeft size={18} />
                </button>
              )}
              <div className="orb relative h-10 w-10 font-display text-sm font-semibold">
                {activeAgent.name.charAt(0).toUpperCase()}
                <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-canvas ${missionRunning ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-[15px] leading-tight tracking-tight">{activeAgent.name}</h1>
                <div className="mt-0.5 flex items-center gap-x-2 font-mono text-[10px] text-text-muted">
                  <span className={missionRunning ? 'text-amber-700' : ''}>{missionRunning ? 'Running' : 'Ready'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate" title="Mission ID">{missionIdLabel}</span>
                </div>
              </div>
            </div>

            <div className="order-last flex w-full shrink-0 justify-center md:order-none md:w-auto">
              <div className="flex gap-1 rounded-full border border-border bg-surface p-1">
                {workspaceTabs.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setWorkspaceTab(id)}
                    aria-pressed={workspaceTab === id}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-all cursor-pointer ${
                      workspaceTab === id
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    <Icon size={13} />
                    <span className="whitespace-nowrap">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => setShowMetrics((shown) => !shown)}
                aria-pressed={showMetrics}
                aria-controls="mission-metrics"
                className={`flex shrink-0 items-center rounded-lg p-2 transition-colors cursor-pointer ${
                  showMetrics ? 'bg-primary-light text-primary' : 'text-text-muted hover:bg-surface-muted hover:text-text-primary'
                }`}
                title={showMetrics ? 'Hide metrics' : 'Show metrics'}
                aria-label="Toggle metrics"
              >
                <BarChart3 size={15} />
              </button>
              <button
                type="button"
                onClick={() => setPublishModalOpen(true)}
                className="flex shrink-0 items-center gap-1.5 rounded-lg p-2 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary cursor-pointer"
                title="Publish agent to external website"
                aria-label="Publish"
              >
                <Globe size={15} /> <span className="hidden xl:inline">Publish</span>
              </button>
              <button
                type="button"
                onClick={handleOpenSettings}
                disabled={isLoadingConfig}
                className="flex shrink-0 items-center gap-1.5 rounded-lg p-2 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary cursor-pointer disabled:opacity-50"
                title="Agent settings"
                aria-label="Settings"
              >
                {isLoadingConfig ? <Loader2 size={15} className="animate-spin text-primary" /> : <Settings size={15} />}
                <span className="hidden xl:inline">Settings</span>
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="flex shrink-0 items-center rounded-lg p-2 text-text-muted transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                title="Clear history"
                aria-label="Clear history"
              >
                <Trash2 size={15} />
              </button>
              <ThemeToggle className="ml-1" />
            </div>
          </div>

          {showMetrics && (
            <MissionKpis
              subAgents={crewRoles.length}
              completed={completedRolesCount}
              running={runningSpecialists}
              activeRole={missionRunning ? activeStep?.role || liveMission?.activeRole : null}
              activeTool={activeTool}
              toolCount={assignedToolCount}
              runTokens={lastRunTokens ?? 0}
              totalTokens={cumulativeTokens}
              confidence={confidenceLabel}
              elapsed={elapsedMs != null ? formatElapsed(elapsedMs) : '—'}
              isRunning={missionRunning}
              isDone={liveMission?.phase === 'done'}
            />
          )}
        </div>

        {/* Mission scope: Overview vs sub-agents — horizontal tabs */}
        {showScopeTabs && (
          <div className="shrink-0 border-b border-border bg-surface/60 px-3 sm:px-5">
            <ScrollRow
              className="-mx-1 flex max-w-full items-center gap-1 px-1 py-1"
              role="tablist"
              aria-label="Mission scope"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'Overview'}
                onClick={() => setActiveTab('Overview')}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                  activeTab === 'Overview'
                    ? 'bg-primary text-white shadow-md shadow-primary/25'
                    : 'border border-border/60 bg-surface/90 text-text-secondary hover:border-primary/30 hover:bg-surface hover:text-text-primary'
                } ${liveMission?.sidebarHighlight === '_audit' ? 'ring-2 ring-violet-400 ring-offset-2' : ''}`}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    activeTab === 'Overview'
                      ? 'bg-surface'
                      : liveMission?.sidebarHighlight === '_audit'
                        ? 'bg-violet-500 animate-pulse'
                        : 'bg-text-secondary/30'
                  }`}
                />
                <span className="max-w-[200px] truncate sm:max-w-none">Mission Overview</span>
              </button>

              {crewRoles.map((sub, i) => {
                const pipelineBlocksCrew = ['planning', 'compiling', 'validating'].includes(liveMission?.pipelinePhase);
                const execBusy = liveMission?.phase === 'running' && !pipelineBlocksCrew;
                const roleLive = execBusy && liveMission?.activeRole === sub.role;
                const isActive = activeTab === sub.role;
                return (
                  <button
                    key={`${sub.role}-${i}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(sub.role)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'border-2 border-primary bg-surface text-primary shadow-sm'
                        : 'border border-transparent bg-surface/60 text-text-secondary hover:border-border/80 hover:bg-surface'
                    } ${roleLive ? 'ring-2 ring-amber-400 ring-offset-1 bg-amber-50/90' : ''}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isActive ? 'bg-primary animate-pulse' : roleLive ? 'scale-125 bg-amber-500 animate-pulse' : 'bg-text-secondary/30'
                      }`}
                    />
                    <span className="max-w-[min(12rem,40vw)] truncate" title={sub.role}>
                      {sub.role}
                    </span>
                  </button>
                );
              })}
            </ScrollRow>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {awayFromLatest && workspaceTab === 'timeline' && (
            <button
              type="button"
              onClick={() => endRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary shadow-md hover:text-text-primary cursor-pointer"
            >
              <ArrowDown size={13} /> Latest
            </button>
          )}
          <div
            ref={scrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              setAwayFromLatest(activeChat.length > 1 && el.scrollHeight - el.scrollTop - el.clientHeight > 160);
            }}
            className={`mx-auto flex min-h-0 w-full flex-1 flex-col px-3 py-2 sm:px-6 ${
              workspaceTab === 'flow'
                ? 'max-w-5xl min-h-0 flex flex-col overflow-hidden'
                : 'overflow-y-auto'
            } custom-scrollbar`}
          >
              {workspaceTab === 'flow' && (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col [&>*]:min-h-0">
                  <CollaborationFlowCanvas
                    crewRoles={crewRoles}
                    liveMission={liveMission}
                    selectedScope={activeTab}
                    onSelectScope={(scope) => {
                      setActiveTab(scope);
                      setWorkspaceTab('timeline');
                    }}
                    variant="workspace"
                    activeTool={activeTool}
                    toolNames={Object.fromEntries(
                      (agentConfig?.tool_metadata || activeAgent._blueprint?.tool_metadata || []).map((tool) => [tool.tool_id, tool.name])
                    )}
                  />
                </div>
              )}
              {workspaceTab === 'timeline' && (
                <div className="mx-auto w-full max-w-3xl py-1">
                  {messagesSection}
                </div>
              )}

          </div>
        </div>

        {/* Input Bar Area */}
        <div className="z-10 shrink-0 px-4 pb-3 pt-1 sm:px-6">
          <div className="mx-auto max-w-3xl">
            {uploadedFiles.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {uploadedFiles.map((file, i) => (
                  <div key={file.file_id || i} className="flex items-center gap-2 bg-surface-subtle border border-border px-3 py-1.5 rounded-lg shadow-xs animate-in slide-in-from-bottom-2 duration-200">
                    <Paperclip size={13} className="text-primary shrink-0" />
                    <span className="text-xs font-semibold text-text-primary truncate max-w-[200px]" title={file.file_id || ''}>
                      {file.filename || (typeof file === 'string' ? file : 'File Attached')}
                    </span>
                    <button onClick={() => setUploadedFiles(prev => prev.filter((_, idx) => idx !== i))} className="text-text-secondary hover:text-red-500 transition-colors cursor-pointer"><X size={14} /></button>
                  </div>
                ))}
              </div>
            )}

            {isUploading && (
              <div className="mb-3 flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-surface-subtle border border-border px-3 py-1.5 rounded-lg shadow-xs">
                  <Loader2 size={13} className="animate-spin text-primary shrink-0" />
                  <span className="text-xs font-medium text-text-secondary">Uploading attachment…</span>
                </div>
              </div>
            )}

            {uploadError && (
              <div className="mb-3 flex items-center justify-between gap-2 px-3 py-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg" role="alert">
                <span className="break-words">{uploadError}</span>
                <button
                  type="button"
                  onClick={() => setUploadError(null)}
                  className="text-red-400 hover:text-red-600 shrink-0 cursor-pointer"
                  title="Dismiss"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {(isDailyQuotaExhausted || isChatLimitReached) && (
              <div className="mb-3 flex items-center gap-2 px-3 py-1.5 text-xs text-amber-600 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                <AlertTriangle size={13} className="shrink-0 text-amber-500" />
                <span>
                  {isDailyQuotaExhausted ? QUOTA_EXHAUSTED_MESSAGE : CHAT_LIMIT_REACHED_MESSAGE}
                </span>
              </div>
            )}
            
            <div className="composer flex items-end gap-2 p-2">
              <ComposerMenu
                items={[
                  { label: 'Upload file', icon: Paperclip, hint: 'Ctrl+U', shortcut: true, title: attachTitle, onClick: handleAttachClick, disabled: isProcessing || isUploading || isAttachBlocked },
                  { label: 'Agent settings', icon: Settings, onClick: handleOpenSettings, divider: true },
                  { label: 'Publish to website', icon: Globe, onClick: () => setPublishModalOpen(true) },
                  { label: 'Run metrics', icon: BarChart3, checked: showMetrics, onClick: () => setShowMetrics((shown) => !shown) },
                  ...(IS_DESKTOP_AGENT ? [] : [
                    { label: 'Integrations', icon: Plug, onClick: () => navigate('/integrations'), divider: true },
                    { label: 'New agent', icon: Plus, onClick: () => navigate('/builder') },
                  ]),
                ]}
              />
              <input type="file" multiple ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
              <textarea
                ref={composerRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={`Message ${activeAgent.name}…`}
                aria-label={`Message ${activeAgent.name}`}
                className="max-h-[200px] min-w-0 flex-1 resize-none border-none bg-transparent py-3 text-sm leading-snug text-text-primary outline-none placeholder:text-text-muted"
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={!input.trim() || isProcessing || isUploading}
                className="send-orb"
                title="Send"
                aria-label="Send"
              >
                <Send size={17} />
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-text-muted select-none [@media(max-height:780px)]:hidden">
              <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line · </span>Meridian – Nova can make mistakes. Verify important information.
            </p>
          </div>
        </div>
        </div>
      </div>

      {/* ── HANDOFF TOASTS ── */}
      <div
        className={`fixed bottom-24 z-50 flex flex-col gap-3 pointer-events-none transition-[right] duration-300 ease-out ${
          tracePanelOpen ? 'right-[360px]' : 'right-14'
        }`}
      >
        {handoffs.map(toast => (
          <div key={toast.id} className="flex items-center gap-3 ink bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-white/10 animate-in slide-in-from-right-10 duration-500 max-w-sm pointer-events-auto">
            <div className={`p-2 rounded-xl ${toast.type === 'handoff' ? 'bg-primary/20 text-primary' : 'bg-green-500/20 text-green-400'}`}>
              {toast.type === 'handoff' ? <ArrowRightLeft size={16} /> : <Activity size={16} />}
            </div>
            <div className="flex-1">
              <p className="text-[11px] font-black uppercase tracking-widest opacity-40 mb-0.5">{toast.type}</p>
              <p className="text-[12px] font-bold leading-tight">{toast.text}</p>
            </div>
            <button onClick={() => setHandoffs(prev => prev.filter(t => t.id !== toast.id))} className="p-1 hover:bg-white/10 rounded-lg"><X size={14} /></button>
          </div>
        ))}
      </div>

      {/* ─── RIGHT: collapsible System Trace + activity ───────────────── */}
      {!tracePanelOpen && (
        <button
          type="button"
          onClick={() => setTracePanelOpen(true)}
          className="flex w-11 shrink-0 flex-col items-center gap-3 border-l border-border bg-surface-subtle py-6 z-20 transition-colors hover:bg-surface group cursor-pointer shadow-xs"
          title="Open System Trace"
          aria-expanded="false"
          aria-controls="system-trace-panel"
        >
          <Activity size={18} className="text-primary shrink-0 group-hover:scale-110 transition-transform" />
          <span className="text-[9px] font-bold uppercase tracking-wider text-text-secondary group-hover:text-primary transition-colors [writing-mode:vertical-rl] rotate-180 select-none">
            Trace
          </span>
        </button>
      )}

      <div
        id="system-trace-panel"
        className={`relative flex shrink-0 overflow-hidden border-border transition-[width] duration-300 ease-out z-20 ${
          tracePanelOpen ? 'w-[340px] border-l' : 'w-0 border-l-0'
        }`}
        aria-hidden={!tracePanelOpen}
      >
        <div className="flex h-full min-h-0 w-[340px] flex-col bg-surface-subtle/50">
          <div className="flex h-[72px] shrink-0 items-center gap-3 border-b border-border bg-surface px-5">
            <div className="rounded-xl bg-primary-light p-2 text-primary shadow-xs border border-primary/20">
              <Activity size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-xs uppercase tracking-wider text-text-primary">System Trace</h2>
                {missionRunning && (
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[8px] font-bold uppercase tracking-widest text-emerald-700 border border-emerald-200">
                    Live
                  </span>
                )}
              </div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Real-time Telemetry</p>
            </div>
            <button
              type="button"
              onClick={() => setTracePanelOpen(false)}
              className="shrink-0 rounded-xl border border-border p-2 text-text-secondary transition-all hover:border-primary/40 hover:bg-surface-subtle hover:text-primary cursor-pointer"
              title="Hide System Trace"
              aria-expanded="true"
              aria-controls="system-trace-panel"
            >
              <ChevronRight size={18} strokeWidth={2} />
            </button>
          </div>

          <div className="border-b border-border bg-surface px-5 pb-3 pt-0">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-text-muted">
              <span>Mission progress</span>
              <span className="text-primary font-bold">{traceProgressPct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-muted border border-border/40">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
                style={{ width: `${traceProgressPct}%` }}
              />
            </div>
          </div>

          <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-5">
            <div className="space-y-6">
              <LiveMissionTrace liveTrace={liveTrace} />

              <div className="my-2 h-px bg-border/60"></div>

              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-text-primary">Activity log</p>
              {activeActivity.length === 0 && (
                <div className="flex flex-col items-center justify-center py-12 text-center opacity-20">
                  <BrainCircuit size={32} className="mb-3 text-text-muted" />
                  <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">Awaiting Instruction</p>
                </div>
              )}
              <div className="relative space-y-3">
                <div className="absolute bottom-2 left-0 top-2 w-px bg-border"></div>
                {activeActivity.map((act, i) => (
                  <div
                    key={act.id}
                    className="group relative animate-in slide-in-from-right-4 duration-300 pl-5"
                    style={{ animationDelay: `${i * 100}ms` }}
                  >
                    <div
                      className={`absolute left-[-3px] top-2 z-10 h-1.5 w-1.5 rounded-full transition-transform group-hover:scale-150 ${
                        act.status === 'processing'
                          ? 'bg-amber-400 shadow-xs'
                          : act.status === 'error'
                            ? 'bg-red-500'
                            : 'bg-primary shadow-xs'
                      }`}
                    ></div>
                    <div className="rounded-xl border border-border bg-surface p-3.5 shadow-xs transition-all hover:shadow-sm">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span
                          className={`rounded px-2 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
                            act.status === 'processing'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : act.status === 'error'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-primary-light text-primary border border-primary/20'
                          }`}
                        >
                          {act.status}
                        </span>
                        <span className="text-[9px] font-medium text-text-muted">{formatTime(act.timestamp)}</span>
                      </div>
                      <p className="text-xs font-semibold leading-relaxed text-text-primary">{act.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Agent DNA editor — full viewport */}
      {showDetails && (
        <div
          className="fixed inset-0 z-[100] flex flex-col h-[100dvh] w-full bg-surface animate-in fade-in duration-300"
          role="dialog"
          aria-modal="true"
          aria-labelledby="agent-dna-editor-title"
        >
          {isLoadingConfig && !editedConfig ? (
            <div className="flex-1 flex flex-col items-center justify-center space-y-4">
              <Loader2 size={36} className="animate-spin text-primary" />
              <p className="text-xs font-black uppercase tracking-widest text-text-secondary">
                Loading Agent DNA Configuration…
              </p>
            </div>
          ) : (
            <AgentDNAEditor
              fullScreen
              config={editedConfig}
              onChange={setEditedConfig}
              onCancel={() => {
                setShowDetails(false);
                setConfigSaveError(null);
              }}
              onConfirm={handleSaveSettings}
              isSaving={isSavingConfig}
              saveError={configSaveError}
            />
          )}
        </div>
      )}

      {/* Premium Clear History Confirmation Dialog */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div 
            className="w-full max-w-md rounded-2xl border border-slate-100 bg-surface p-6 shadow-2xl animate-in zoom-in-95 duration-200"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-history-title"
          >
            <div className="flex items-center gap-3.5 border-b border-slate-100 pb-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-500">
                <AlertTriangle size={20} className="animate-pulse" />
              </div>
              <div>
                <h3 id="clear-history-title" className="text-base font-black text-text-primary">
                  Clear Agent History
                </h3>
                <p className="text-[9px] font-black uppercase tracking-[0.15em] text-red-500/80">
                  Critical Handoff Wipe
                </p>
              </div>
            </div>

            <div className="my-5">
              <p className="text-sm font-semibold leading-relaxed text-text-secondary">
                Are you sure you want to clear <strong className="text-text-primary">{activeAgent.name}</strong>'s complete history?
              </p>
              <div className="mt-3 rounded-xl bg-slate-50 border border-slate-100 p-3.5">
                <p className="text-[11px] font-bold text-text-secondary/70 leading-snug">
                  This will permanently delete all conversation threads, active messages, vector memories, and backend telemetry contexts. <strong>This action cannot be undone.</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="rounded-xl border border-slate-200 bg-surface px-4.5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await clearAgentHistory(activeAgent.id);
                    setThreadId(null);
                    setAgentChatId(null);
                    setUploadedFiles([]);
                    setUploadError(null);
                    setLastRunTokens(0);
                    setCumulativeTokens(0);
                    setShowClearConfirm(false);
                  } catch (err) {
                    console.error(err);
                  }
                }}
                className="flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-700 shadow-md shadow-red-600/20 transition-all cursor-pointer"
              >
                <Trash2 size={14} /> Yes, Clear History
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── PUBLISH AGENT MODAL ─────────────────────────────────── */}
      <PublishAgentModal
        isOpen={publishModalOpen}
        onClose={() => setPublishModalOpen(false)}
        agent={activeAgent}
      />
    </div>
  );
}
