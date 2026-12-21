import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Settings, X, CheckCircle2, Plus, Send, ShieldCheck, ShieldAlert, 
  TriangleAlert, RefreshCw, Search, Check, AlertCircle, Wrench, Bot,
  Upload, FileText, Paperclip, Loader2
} from 'lucide-react';
import Badge from './Badge';
import Button from './Button';
import { useMcp } from '../context/McpContext';
import { apiUploadFile, apiDeleteAgentFile, apiGetAgentFile } from '../services/api';

/** Helper to persist agent files in localStorage */
const saveAgentFilesToStorage = (id, files) => {
  if (!id || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`meridian_agent_files_${id}`, JSON.stringify(files || []));
  } catch (err) {
    console.warn('Failed to save agent files to local storage:', err);
  }
};

const getAgentFilesFromStorage = (id) => {
  if (!id || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`meridian_agent_files_${id}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const formatFileSize = (bytes) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

/** Defensive helper to extract tool metadata from backend builderTool items */
const extractToolMeta = (tool) => {
  if (typeof tool === 'string') {
    return {
      id: tool,
      name: tool,
      rawName: tool,
      version: '1.0.0',
      displayName: tool.replace(/_/g, ' '),
      description: '',
      category: '',
      riskLevel: 'READ',
      requiresApproval: false,
      sourceType: 'native',
      serverName: 'Native',
    };
  }
  const id = tool?.capability_id || tool?.id || tool?.name || '';
  const rawName = tool?.name || id;
  const version = tool?.version || tool?.spec?.version || '1.0.0';
  const displayName = tool?.display_name || tool?.spec?.builder_metadata?.display_name || tool?.spec?.display_name || tool?.name || id.replace(/_/g, ' ');
  const description = tool?.description || tool?.spec?.description || '';
  const category = tool?.category || tool?.spec?.category || '';
  const riskLevel = String(tool?.risk_level || tool?.spec?.risk_level || 'READ').toUpperCase();
  const requiresApproval = Boolean(tool?.requires_approval ?? tool?.spec?.requires_approval);
  const serverName = tool?.server_name || tool?.spec?.builder_metadata?.server_name || tool?.spec?.server_name || (tool?.source_type === 'native' || tool?.spec?.builder_metadata?.source_type === 'native' ? 'Native' : '');
  const sourceType = tool?.source_type || tool?.spec?.builder_metadata?.source_type || (serverName === 'Native' ? 'native' : 'mcp');

  return {
    id,
    name: id,
    rawName,
    version,
    displayName,
    description,
    category,
    riskLevel,
    requiresApproval,
    sourceType,
    serverName,
  };
};

export default function AgentDNAEditor({ 
  config, 
  onChange, 
  onCancel, 
  onConfirm, 
  isNew = false, 
  fullScreen = false,
  isSaving = false,
  saveError = null,
}) {
  const { 
    builderTools = [], 
    builderToolsLoading, 
    builderToolsError, 
    fetchBuilderTools 
  } = useMcp();

  const [showAllTools, setShowAllTools] = useState(false);
  const [toolSearch, setToolSearch] = useState('');
  const [isRetrying, setIsRetrying] = useState(false);
  const [isUploadingDnaFile, setIsUploadingDnaFile] = useState(false);
  const [dnaFileError, setDnaFileError] = useState(null);
  const dnaFileInputRef = useRef(null);
  const hasFetchedToolsRef = useRef(false);

  const agentIdentifier = config?.id || config?.agent_id || config?._id || '';

  const attachedFiles = useMemo(() => {
    if (Array.isArray(config?.attached_files) && config.attached_files.length > 0) {
      return config.attached_files;
    }
    if (Array.isArray(config?.files) && config.files.length > 0) {
      return config.files;
    }
    if (Array.isArray(config?.config?.attached_files) && config.config.attached_files.length > 0) {
      return config.config.attached_files;
    }
    if (agentIdentifier) {
      return getAgentFilesFromStorage(agentIdentifier);
    }
    return [];
  }, [config?.attached_files, config?.files, config?.config?.attached_files, agentIdentifier]);

  // Fetch full file details using GET /api/agents/files/{file_id} when only file_ids exist
  useEffect(() => {
    const rawIds = (
      config?.attached_file_ids ||
      config?.file_ids ||
      config?.config?.file_ids ||
      []
    ).filter(Boolean);

    if (rawIds.length > 0 && attachedFiles.length === 0) {
      let isMounted = true;
      (async () => {
        try {
          const fetched = await Promise.all(
            rawIds.map(async (id) => {
              try {
                const res = await apiGetAgentFile(id);
                return {
                  file_id: res.file_id || id,
                  name: res.filename || id,
                  size: res.size_bytes || 0,
                  content_type: res.content_type || '',
                  index_status: res.index_status || 'ready',
                };
              } catch {
                return { file_id: id, name: id, size: 0, index_status: 'ready' };
              }
            })
          );
          if (isMounted && fetched.length > 0) {
            updateConfig({ attached_files: fetched });
            if (agentIdentifier) {
              saveAgentFilesToStorage(agentIdentifier, fetched);
            }
          }
        } catch (err) {
          console.warn('Failed to load file details via get_agent_file:', err);
        }
      })();
      return () => {
        isMounted = false;
      };
    }
  }, [config?.attached_file_ids, config?.file_ids, config?.config?.file_ids, attachedFiles.length, agentIdentifier]);

  const handleDnaFileUpload = async (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (!selectedFiles.length) return;

    if (dnaFileInputRef.current) dnaFileInputRef.current.value = '';

    const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
    const oversizedFile = selectedFiles.find(file => file.size > MAX_FILE_SIZE);

    if (oversizedFile) {
      setDnaFileError('Please select the file less than 50MB');
      return;
    }

    setDnaFileError(null);
    setIsUploadingDnaFile(true);
    try {
      const response = await apiUploadFile(selectedFiles);
      const newFiles = (response?.files || []).map(f => ({
        file_id: f.file_id,
        name: f.filename || f.name,
        size: f.size_bytes || f.size || 0,
        content_type: f.content_type || '',
        index_status: f.index_status || 'queued',
      }));

      if (newFiles.length > 0) {
        const updatedFiles = [...attachedFiles, ...newFiles];
        const updatedIds = updatedFiles.map(f => f.file_id).filter(Boolean);
        updateConfig({
          attached_files: updatedFiles,
          attached_file_ids: updatedIds,
        });
        if (agentIdentifier) {
          saveAgentFilesToStorage(agentIdentifier, updatedFiles);
        }
      }

      if (response?.errors && response.errors.length > 0) {
        const errorDetail = response.errors.map(err => `${err.filename}: ${err.detail || err.code}`).join('; ');
        setDnaFileError(`Some files could not be processed: ${errorDetail}`);
      }
    } catch (err) {
      console.error('Failed to upload file in settings:', err);
      setDnaFileError(err.message || 'File upload failed');
    } finally {
      setIsUploadingDnaFile(false);
    }
  };

  const handleRemoveDnaFile = async (idxToRemove) => {
    const fileToRemove = attachedFiles[idxToRemove];
    const nextFiles = attachedFiles.filter((_, idx) => idx !== idxToRemove);
    const nextIds = nextFiles.map(f => f.file_id).filter(Boolean);

    updateConfig({
      attached_files: nextFiles,
      attached_file_ids: nextIds,
    });

    if (agentIdentifier) {
      saveAgentFilesToStorage(agentIdentifier, nextFiles);
    }

    if (fileToRemove?.file_id) {
      try {
        await apiDeleteAgentFile(fileToRemove.file_id);
      } catch (err) {
        console.error('Failed to delete file from backend:', err);
      }
    }
  };

  // Safely trigger catalog fetch if not already loaded
  useEffect(() => {
    if (!hasFetchedToolsRef.current && builderTools.length === 0 && !builderToolsLoading && !builderToolsError) {
      hasFetchedToolsRef.current = true;
      fetchBuilderTools().catch(() => {});
    }
  }, [builderTools.length, builderToolsLoading, builderToolsError, fetchBuilderTools]);

  const handleRetryTools = async () => {
    setIsRetrying(true);
    try {
      await fetchBuilderTools();
    } catch (err) {
      console.error('Retry fetching builder tools failed:', err);
    } finally {
      setIsRetrying(false);
    }
  };

  if (!config) return null;

  const shellClass = fullScreen
    ? 'bg-surface w-full h-full min-h-0 overflow-hidden flex flex-col rounded-none shadow-none border-0'
    : 'bg-surface rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden border border-border flex flex-col max-h-[90vh]';

  const updateConfig = (updates) => {
    onChange({ ...config, ...updates });
  };

  const parsedTools = useMemo(() => {
    const catalogList = (builderTools || []).map(extractToolMeta);
    const catalogIds = new Set(catalogList.map(t => t.id));
    const metadataList = (config?.tool_metadata || [])
      .map(extractToolMeta)
      .filter(t => t.id && !catalogIds.has(t.id));
    return [...catalogList, ...metadataList];
  }, [builderTools, config?.tool_metadata]);

  const toolLookupMap = useMemo(() => {
    const map = new Map();
    parsedTools.forEach(t => {
      if (t.id) map.set(t.id, t);
      if (t.rawName) map.set(t.rawName, t);
      if (t.displayName) map.set(t.displayName, t);
      if (t.id) map.set(t.id.toLowerCase(), t);
      if (t.rawName) map.set(t.rawName.toLowerCase(), t);
      if (t.displayName) map.set(t.displayName.toLowerCase(), t);
    });
    return map;
  }, [parsedTools]);

  const canonicalizeToolId = (toolKey) => {
    if (!toolKey) return '';
    const keyStr = String(toolKey).trim();
    const meta = toolLookupMap.get(keyStr) || toolLookupMap.get(keyStr.toLowerCase());
    return meta?.id || keyStr;
  };

  const buildToolRefs = (toolsList, existingRefs = config?.tool_refs) => {
    const existingRefMap = new Map();
    (existingRefs || []).forEach(r => {
      if (r?.tool_id) existingRefMap.set(r.tool_id, r.version);
    });
    const canonicalTools = Array.from(new Set((toolsList || []).map(canonicalizeToolId).filter(Boolean)));
    return canonicalTools.map(toolId => {
      const toolMeta = toolLookupMap.get(toolId) || toolLookupMap.get(toolId.toLowerCase());
      return {
        tool_id: toolId,
        version: existingRefMap.get(toolId) || toolMeta?.version || '1.0.0',
      };
    });
  };

  // Sync tool_refs and canonicalize tools on mount or when catalog/config tools change
  useEffect(() => {
    if (!config) return;
    const currentToolsRaw = Array.isArray(config.tools) ? config.tools : [];
    const canonicalTools = Array.from(new Set(currentToolsRaw.map(canonicalizeToolId).filter(Boolean)));
    
    const currentRefs = Array.isArray(config.tool_refs) ? config.tool_refs : [];
    const currentRefIds = new Set(currentRefs.map(r => r.tool_id));
    const canonicalToolSet = new Set(canonicalTools);
    
    const isToolsSame = currentToolsRaw.length === canonicalTools.length && 
      currentToolsRaw.every((t, i) => t === canonicalTools[i]);
    const isRefsSynced = currentRefIds.size === canonicalToolSet.size && 
      [...canonicalToolSet].every(id => currentRefIds.has(id)) &&
      currentRefs.length === canonicalTools.length;

    if (!isToolsSame || !isRefsSynced) {
      const syncedRefs = buildToolRefs(canonicalTools, config.tool_refs);
      updateConfig({ 
        tools: canonicalTools,
        tool_refs: syncedRefs 
      });
    }
  }, [parsedTools.length, config?.tools, config?.tool_refs]);

  const filteredTools = useMemo(() => {
    if (!toolSearch.trim()) return parsedTools;
    const q = toolSearch.toLowerCase();
    return parsedTools.filter(t => 
      t.id.toLowerCase().includes(q) ||
      t.displayName.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.serverName.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  }, [parsedTools, toolSearch]);

  const handleToggleTool = (toolIdOrName) => {
    const targetId = canonicalizeToolId(toolIdOrName);
    if (!targetId) return;

    const currentTools = Array.from(new Set((config.tools || []).map(canonicalizeToolId).filter(Boolean)));
    const isEnabled = currentTools.includes(targetId);
    const nextTools = isEnabled
      ? currentTools.filter(t => t !== targetId)
      : [...currentTools, targetId];

    let nextRoles = (config.crew_roles || []).map(role => ({
      ...role,
      assigned_tools: (role.assigned_tools || []).map(canonicalizeToolId).filter(t => nextTools.includes(t)),
    }));

    const nextToolRefs = buildToolRefs(nextTools);
    
    // Clean up governance for deselected tool
    const nextGovernance = { ...(config.tool_governance || {}) };
    if (isEnabled && nextGovernance[targetId]) {
      delete nextGovernance[targetId];
    }

    updateConfig({
      tools: nextTools,
      tool_refs: nextToolRefs,
      crew_roles: nextRoles,
      tool_governance: nextGovernance,
    });
  };

  const handleSelectAll = () => {
    const allIds = Array.from(new Set(parsedTools.map(t => t.id).filter(Boolean)));
    const nextToolRefs = buildToolRefs(allIds);
    updateConfig({ tools: allIds, tool_refs: nextToolRefs });
  };

  const handleClearAll = () => {
    const nextRoles = (config.crew_roles || []).map(role => ({
      ...role,
      assigned_tools: [],
    }));
    updateConfig({ tools: [], tool_refs: [], tool_governance: {}, crew_roles: nextRoles });
  };

  return (
    <div className={shellClass}>
      {/* ─── HEADER ─── */}
      <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-surface-subtle/50 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary-light border border-primary/20 flex items-center justify-center text-primary">
            <Settings size={16} />
          </div>
          <div>
            <h3 id="agent-dna-editor-title" className="text-sm font-bold text-text-primary tracking-tight">
              {isNew ? 'Review Agent DNA' : 'Agent DNA Configuration'}
            </h3>
            <p className="text-[11px] text-text-muted">Fine-tune persona, multi-agent roles, and tool bindings</p>
          </div>
        </div>
        {onCancel && (
          <button 
            type="button"
            onClick={onCancel} 
            className="p-1.5 text-text-muted hover:text-text-primary hover:bg-surface-subtle rounded-lg border border-transparent hover:border-border transition-colors cursor-pointer"
            title="Close editor"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* ─── CONTENT AREA ─── */}
      <div className={`flex-1 p-6 sm:p-8 space-y-6 overflow-y-auto custom-scrollbar min-h-0 ${fullScreen ? 'pb-6' : ''}`}>
        
        {/* Agent Identity Banner */}
        <div className="flex items-center gap-4 p-4 rounded-xl border border-border bg-surface shadow-2xs">
          <div className="w-12 h-12 bg-primary-light border border-primary/20 rounded-xl flex items-center justify-center text-primary font-bold text-xl shadow-2xs">
            {config.name?.charAt(0).toUpperCase() || 'A'}
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-bold text-text-primary text-lg truncate tracking-tight">{config.name || 'Unnamed Agent'}</h4>
            <div className="flex items-center gap-2 mt-1">
              <Badge variant="primary" size="sm">DNA Architecture</Badge>
              <Badge variant="secondary" size="sm">
                {isNew ? 'Reviewing Blueprint' : 'Configured'}
              </Badge>
            </div>
          </div>
        </div>

        {saveError && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-red-700 animate-in fade-in text-xs">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
            <div className="space-y-0.5">
              <p className="font-semibold text-red-800">Configuration Save Failed</p>
              <p className="text-red-700 font-normal">{saveError}</p>
            </div>
          </div>
        )}

        {/* ─── MAIN FORM SECTIONS ─── */}
        <div className="space-y-6">
          <div className="p-5 sm:p-6 bg-surface-subtle/30 rounded-xl space-y-6 border border-border">
            
            {/* AGENT NAME */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                <span>Display Name</span>
              </label>
              <input 
                value={config.name || ""}
                onChange={(e) => updateConfig({ name: e.target.value })}
                placeholder="Agent Name"
                className="w-full bg-surface border border-border rounded-xl px-3.5 py-2.5 text-sm font-medium text-text-primary focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all shadow-2xs"
              />
            </div>

            {/* EMAIL STRATEGY */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                <span>Email Dispatch Strategy</span>
              </label>
              <select 
                value={config.executor_policy?.email_strategy || 'auto'}
                onChange={(e) => updateConfig({
                  executor_policy: { ...config.executor_policy, email_strategy: e.target.value }
                })}
                className="w-full bg-surface border border-border rounded-xl px-3.5 py-2.5 text-sm font-medium text-text-primary focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all shadow-2xs cursor-pointer"
              >
                <option value="auto">Auto-Determine (Context Aware)</option>
                <option value="broadcast">Broadcast (Multi-Recipient)</option>
                <option value="winner_only">Selective (Targeted Result)</option>
              </select>
            </div>

            {/* ATTACHED KNOWLEDGE FILES */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                    <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                    <span>Attached Knowledge Files</span>
                  </label>
                  {attachedFiles.length > 0 && (
                    <div className="px-2 py-0.5 bg-primary-light rounded-md border border-primary/20 text-[11px] font-semibold text-primary">
                      {attachedFiles.length} {attachedFiles.length === 1 ? 'File' : 'Files'} Attached
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    multiple
                    ref={dnaFileInputRef}
                    onChange={handleDnaFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => dnaFileInputRef.current?.click()}
                    disabled={isUploadingDnaFile}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border hover:border-primary/40 rounded-lg text-xs font-semibold text-text-primary hover:text-primary transition-all cursor-pointer shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed"
                    title="Upload reference files (Max 50MB)"
                  >
                    {isUploadingDnaFile ? (
                      <Loader2 size={13} className="text-primary animate-spin" />
                    ) : (
                      <Upload size={13} className="text-primary" />
                    )}
                    <span>{isUploadingDnaFile ? 'Uploading…' : 'Upload File'}</span>
                  </button>
                </div>
              </div>

              {dnaFileError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-2 text-xs text-red-700 animate-in fade-in">
                  <div className="flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0 text-red-600" />
                    <span>{dnaFileError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDnaFileError(null)}
                    className="p-1 text-red-400 hover:text-red-700 rounded transition-colors cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {attachedFiles.length === 0 ? (
                <div className="p-5 bg-surface border border-dashed border-border rounded-xl text-center space-y-2 shadow-2xs">
                  <div className="w-9 h-9 mx-auto rounded-xl bg-surface-subtle border border-border flex items-center justify-center text-text-muted">
                    <Paperclip size={18} />
                  </div>
                  <p className="text-xs font-semibold text-text-primary">No knowledge files attached</p>
                  <p className="text-[11px] text-text-muted max-w-sm mx-auto">
                    Files uploaded during agent creation or attached here provide contextual knowledge for this agent (Max 50MB).
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {attachedFiles.map((file, idx) => (
                    <div
                      key={file.file_id || `${file.name}-${idx}`}
                      className="flex items-center justify-between gap-2 p-3 bg-surface border border-border rounded-xl text-xs hover:border-primary/40 transition-colors shadow-2xs group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-primary-light/60 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                          <FileText size={16} />
                        </div>
                        <div className="truncate">
                          <p className="font-semibold text-text-primary truncate" title={file.name || file.filename}>
                            {file.name || file.filename || 'Attached Document'}
                          </p>
                          <div className="flex items-center gap-2 text-[10px] text-text-muted mt-0.5">
                            <span>{formatFileSize(file.size || file.size_bytes || 0)}</span>
                            {file.index_status && (
                              <span className="capitalize px-1.5 py-0.2 bg-slate-100 rounded text-slate-600 font-medium text-[9px]">
                                {file.index_status}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDnaFile(idx)}
                        className="p-1.5 rounded-lg text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                        title="Remove attached file"
                        aria-label={`Remove ${file.name || file.filename}`}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* GLOBAL TOOLKIT */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                    <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                    <span>Active Toolkit</span>
                  </label>
                  <div className="px-2 py-0.5 bg-primary-light rounded-md border border-primary/20 text-[11px] font-semibold text-primary">
                    {(config.tools || []).length} / {parsedTools.length} Tools Enabled
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  {showAllTools && parsedTools.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleSelectAll}
                        className="text-xs font-medium text-text-secondary hover:text-primary px-2.5 py-1 rounded-lg border border-border hover:border-primary/40 bg-surface transition-all cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="text-xs font-medium text-text-secondary hover:text-red-600 px-2.5 py-1 rounded-lg border border-border hover:border-red-300 bg-surface transition-all cursor-pointer"
                      >
                        Clear All
                      </button>
                    </>
                  )}

                  <button 
                    type="button"
                    onClick={() => setShowAllTools(!showAllTools)} 
                    className={`text-xs font-semibold transition-all flex items-center gap-1.5 px-3 py-1.5 rounded-lg border cursor-pointer ${
                      showAllTools 
                        ? 'ink bg-slate-900 text-white border-slate-900 shadow-xs' 
                        : 'text-primary border-primary/20 hover:bg-primary-light bg-surface'
                    }`}
                  >
                    <Plus size={13} className={showAllTools ? 'rotate-45 transition-transform' : 'transition-transform'} />
                    <span>{showAllTools ? "Collapse Library" : "Expand Library"}</span>
                  </button>
                </div>
              </div>
              
              <div className="p-4 sm:p-5 bg-surface border border-border rounded-xl space-y-4 shadow-2xs">
                {/* Loading State */}
                {(builderToolsLoading || isRetrying) && parsedTools.length === 0 && (
                  <div className="space-y-3 py-4">
                    <div className="flex items-center justify-center gap-2 text-text-secondary text-xs font-medium mb-2">
                      <RefreshCw size={14} className="animate-spin text-primary" />
                      Loading backend tool catalog...
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {[1, 2, 3, 4].map(n => (
                        <div key={n} className="p-3.5 rounded-xl border border-border bg-surface-subtle/50 animate-pulse space-y-2">
                          <div className="h-4 bg-slate-200 rounded w-1/2"></div>
                          <div className="h-3 bg-slate-100 rounded w-3/4"></div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Error State */}
                {!builderToolsLoading && !isRetrying && builderToolsError && parsedTools.length === 0 && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2 text-left">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="flex-1 space-y-0.5">
                        <h5 className="text-xs font-semibold text-amber-900">
                          Unable to load available tools
                        </h5>
                        <p className="text-xs text-amber-700 font-normal">
                          {builderToolsError.includes('503') 
                            ? 'The capability subsystem is currently unavailable (503). You may retry to connect to the backend catalog.'
                            : builderToolsError}
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleRetryTools}
                        disabled={isRetrying}
                        className="flex items-center gap-1.5 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium shadow-xs transition-all cursor-pointer"
                      >
                        <RefreshCw size={12} className={isRetrying ? 'animate-spin' : ''} />
                        <span>Retry</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Empty State */}
                {!builderToolsLoading && !isRetrying && !builderToolsError && parsedTools.length === 0 && (
                  <div className="text-center py-6 space-y-2">
                    <Wrench size={22} className="mx-auto text-text-muted" />
                    <p className="text-xs font-medium text-text-secondary">
                      No tools are currently available.
                    </p>
                  </div>
                )}

                {/* Compact View (When library is collapsed) */}
                {!showAllTools && parsedTools.length > 0 && (
                  <div>
                    {(config.tools || []).length === 0 ? (
                      <div className="text-center py-6 space-y-2">
                        <p className="text-xs text-text-muted">
                          No tools assigned to this agent yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowAllTools(true)}
                          className="text-xs font-semibold text-primary hover:text-primary-hover inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={13} /> Open Library to Add Tools
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {(config.tools || []).map(toolItem => {
                          const toolId = canonicalizeToolId(toolItem);
                          const meta = toolLookupMap.get(toolId) || extractToolMeta(toolId);
                          const assignedRoles = (config.crew_roles || []).filter(role => 
                            (role.assigned_tools || []).map(canonicalizeToolId).includes(toolId)
                          );
                          const isAssigned = assignedRoles.length > 0;
                          const isOrphaned = !isAssigned;

                          return (
                            <div 
                              key={toolId}
                              className={`group relative inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                                isAssigned 
                                  ? 'bg-primary-light text-primary border-primary/20 shadow-2xs' 
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              <span className="font-semibold">{meta.displayName}</span>
                              
                              {meta.serverName && (
                                <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                                  meta.serverName === 'Native'
                                    ? 'bg-surface/80 text-slate-700 border border-slate-200'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                  {meta.serverName}
                                </span>
                              )}
                              
                              {meta.riskLevel && (
                                <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                                  meta.riskLevel === 'READ' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                  meta.riskLevel === 'WRITE' ? 'bg-amber-100 text-amber-800' :
                                  'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}>
                                  {meta.riskLevel}
                                </span>
                              )}
                              
                              {meta.requiresApproval && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200 font-semibold flex items-center gap-0.5">
                                  <ShieldAlert size={10} /> Approval Required
                                </span>
                              )}

                              {isAssigned && (
                                <span className="px-1.5 py-0.2 bg-primary/20 rounded text-[10px] font-bold text-primary" title={`Assigned to ${assignedRoles.length} sub-agent(s)`}>
                                  {assignedRoles.length}
                                </span>
                              )}

                              {isOrphaned && (
                                <div className="relative flex items-center">
                                  <TriangleAlert size={13} className="text-amber-600" />
                                  <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-48 p-2 ink bg-slate-900 text-white text-[10px] rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-[60] shadow-lg text-center font-medium">
                                    Enabled globally but not assigned to any sub-agent.
                                  </div>
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() => handleToggleTool(toolId)}
                                className="p-0.5 text-text-muted hover:text-red-600 transition-colors ml-0.5 cursor-pointer"
                                title="Remove from agent"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Expanded Library View */}
                {showAllTools && parsedTools.length > 0 && (
                  <div className="space-y-3">
                    {/* Search Filter */}
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                      <input
                        type="text"
                        placeholder="Search tools by name, description, server or category..."
                        value={toolSearch}
                        onChange={(e) => setToolSearch(e.target.value)}
                        className="w-full bg-surface border border-border rounded-xl pl-8 pr-8 py-2 text-xs font-medium text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all"
                      />
                      {toolSearch && (
                        <button
                          type="button"
                          onClick={() => setToolSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary p-0.5 cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    {/* Dynamic Tool Grid */}
                    {filteredTools.length === 0 ? (
                      <p className="text-xs text-text-muted font-medium text-center py-6">
                        No tools match your search query.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
                        {filteredTools.map(tool => {
                          const toolId = tool.id;
                          const isEnabled = (config.tools || []).map(canonicalizeToolId).includes(toolId);
                          const assignedRoles = (config.crew_roles || []).filter(role => 
                            (role.assigned_tools || []).map(canonicalizeToolId).includes(toolId)
                          );
                          const isAssigned = assignedRoles.length > 0;
                          const isOrphaned = isEnabled && !isAssigned;

                          return (
                            <div
                              key={toolId}
                              onClick={() => handleToggleTool(toolId)}
                              className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all duration-150 select-none flex flex-col justify-between gap-2 shadow-2xs ${
                                isEnabled
                                  ? 'bg-primary-light/30 border-primary ring-1 ring-primary/20'
                                  : 'bg-surface border-border hover:border-primary/40 hover:bg-surface-subtle/50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-0.5 flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs font-bold text-text-primary truncate">
                                      {tool.displayName}
                                    </span>
                                    {isOrphaned && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200" title="Enabled but not assigned to any sub-agent">
                                        <TriangleAlert size={10} /> Unassigned
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-text-muted truncate">
                                    {tool.id}
                                  </div>
                                </div>

                                <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                  isEnabled ? 'bg-primary border-primary text-white' : 'border-border bg-surface'
                                }`}>
                                  {isEnabled && <Check size={12} strokeWidth={3} />}
                                </div>
                              </div>

                              {tool.description && (
                                <p className="text-[11px] text-text-secondary leading-relaxed line-clamp-2">
                                  {tool.description}
                                </p>
                              )}

                              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-border/50 text-[10px]">
                                {tool.serverName && (
                                  <span className={`font-semibold px-1.5 py-0.2 rounded border ${
                                    tool.serverName === 'Native'
                                      ? 'bg-surface-subtle text-text-secondary border-border'
                                      : 'bg-blue-50 text-blue-700 border-blue-200'
                                  }`}>
                                    {tool.serverName}
                                  </span>
                                )}

                                {tool.riskLevel && (
                                  <span className={`font-semibold px-1.5 py-0.2 rounded border ${
                                    tool.riskLevel === 'READ' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                    tool.riskLevel === 'WRITE' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                    'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}>
                                    {tool.riskLevel}
                                  </span>
                                )}

                                {tool.requiresApproval && (
                                  <span className="font-semibold px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200 flex items-center gap-1">
                                    <ShieldAlert size={10} /> Approval Required
                                  </span>
                                )}

                                {tool.category && (
                                  <span className="font-medium text-text-muted ml-auto">
                                    {tool.category}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* CORE MISSION */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                <span>Core Mission (System Prompt)</span>
              </label>
              <textarea 
                value={config.system_prompt || ""}
                onChange={(e) => updateConfig({ system_prompt: e.target.value })}
                className="w-full bg-surface border border-border rounded-xl p-3.5 text-xs sm:text-sm font-normal text-text-primary focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all shadow-2xs min-h-[120px] leading-relaxed"
                placeholder="Define the core persona and overarching rules for this agent..."
              />
            </div>

            {/* WORKFORCE MANAGEMENT */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                  <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                  <span>Workforce Composition (Sub-Agents)</span>
                </label>
                <button 
                  type="button"
                  onClick={() => {
                    const next = [...(config.crew_roles || [])];
                    next.push({ role: "New Agent", goal: "Complete sub-tasks", backstory: "Persona prompt...", assigned_tools: [] });
                    updateConfig({ crew_roles: next });
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-primary-light border border-primary/20 rounded-lg text-xs font-semibold text-primary hover:bg-primary-light/80 transition-colors cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Recruit Sub-Agent</span>
                </button>
              </div>

              <div className="space-y-3">
                {(config.crew_roles || []).map((sub, idx) => (
                  <div key={idx} className="bg-surface border border-border rounded-xl p-4 sm:p-5 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between gap-3 border-b border-border pb-2.5">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <Bot size={16} className="text-primary shrink-0" />
                        <input 
                          value={sub.role}
                          onChange={(e) => {
                            const next = [...config.crew_roles];
                            next[idx] = { ...next[idx], role: e.target.value };
                            updateConfig({ crew_roles: next });
                          }}
                          className="bg-transparent border-none text-sm font-bold text-primary p-0 focus:ring-0 w-full outline-none"
                          placeholder="Sub-Agent Role Name"
                        />
                      </div>
                      <button 
                        type="button"
                        onClick={() => {
                          const next = config.crew_roles.filter((_, i) => i !== idx);
                          updateConfig({ crew_roles: next });
                        }} 
                        className="text-text-muted hover:text-red-600 transition-colors p-1 cursor-pointer"
                        title="Remove sub-agent"
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-text-secondary">Primary Goal</label>
                      <input 
                        value={sub.goal}
                        onChange={(e) => {
                          const next = [...config.crew_roles];
                          next[idx] = { ...next[idx], goal: e.target.value };
                          updateConfig({ crew_roles: next });
                        }}
                        placeholder="Sub-agent goal..."
                        className="w-full bg-surface-subtle/50 border border-border rounded-lg px-3 py-1.5 text-xs font-medium text-text-primary focus:bg-surface focus:border-primary outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-text-secondary">Backstory & Instructions</label>
                      <textarea 
                        value={sub.backstory}
                        onChange={(e) => {
                          const next = [...config.crew_roles];
                          next[idx] = { ...next[idx], backstory: e.target.value };
                          updateConfig({ crew_roles: next });
                        }}
                        placeholder="Sub-agent backstory and execution instructions..."
                        className="w-full bg-surface-subtle/50 border border-border rounded-lg px-3 py-1.5 text-xs font-normal text-text-primary focus:bg-surface focus:border-primary outline-none min-h-[70px] leading-relaxed"
                      />
                    </div>
                    
                    {(sub.assigned_tools || []).includes('send_email') && (
                      <div className="space-y-1.5 p-3.5 bg-primary-light/40 rounded-xl border border-primary/20">
                        <label className="text-xs font-semibold text-primary flex items-center gap-1.5">
                          <Send size={12} />
                          <span>Role Communication Protocol</span>
                        </label>
                        <textarea 
                          placeholder="Email drafting instructions..."
                          value={sub.communication_protocol || ""}
                          onChange={(e) => {
                            const next = [...config.crew_roles];
                            next[idx] = { ...next[idx], communication_protocol: e.target.value };
                            updateConfig({ crew_roles: next });
                          }}
                          className="w-full bg-surface border border-primary/20 rounded-lg px-3 py-1.5 text-xs font-normal text-text-primary focus:ring-2 focus:ring-primary/10 outline-none min-h-[50px]"
                        />
                      </div>
                    )}

                    <div className="space-y-2 pt-1">
                      <label className="text-[11px] font-semibold text-text-secondary">Assigned Permissions & Tools</label>
                      <div className="flex flex-wrap gap-1.5">
                        {(config.tools || []).map(toolItem => {
                          const toolId = canonicalizeToolId(toolItem);
                          const isAssigned = (sub.assigned_tools || []).map(canonicalizeToolId).includes(toolId);
                          const meta = toolLookupMap.get(toolId) || extractToolMeta(toolId);
                          return (
                            <button 
                              key={toolId}
                              type="button"
                              onClick={() => {
                                const nextRoles = [...(config.crew_roles || [])];
                                const currentAssigned = (sub.assigned_tools || []).map(canonicalizeToolId);
                                const isAssignedNow = currentAssigned.includes(toolId);
                                const nextAssigned = isAssignedNow 
                                  ? currentAssigned.filter(t => t !== toolId) 
                                  : [...currentAssigned, toolId];
                                
                                nextRoles[idx] = { ...sub, assigned_tools: nextAssigned };

                                const currentTools = Array.from(new Set((config.tools || []).map(canonicalizeToolId).filter(Boolean)));
                                const nextTools = isAssignedNow 
                                  ? currentTools 
                                  : Array.from(new Set([...currentTools, toolId]));

                                const nextToolRefs = buildToolRefs(nextTools);

                                updateConfig({ 
                                  crew_roles: nextRoles,
                                  tools: nextTools,
                                  tool_refs: nextToolRefs,
                                });
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                isAssigned 
                                  ? 'bg-primary-light text-primary border border-primary/30 font-semibold shadow-2xs' 
                                  : 'bg-surface-subtle text-text-muted border border-border hover:border-primary/30'
                              }`}
                              title={meta.displayName || toolId}
                            >
                              {meta.displayName || toolId.split('_')[0]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))}

                <button 
                  type="button"
                  onClick={() => {
                    const next = [...(config.crew_roles || [])];
                    next.push({ role: "New Agent", goal: "Complete sub-tasks", backstory: "Persona prompt...", assigned_tools: [] });
                    updateConfig({ crew_roles: next });
                  }} 
                  className="w-full py-3 border border-dashed border-border rounded-xl text-xs font-semibold text-primary hover:bg-surface hover:border-primary/40 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Recruit New Sub-Agent</span>
                </button>
              </div>
            </div>

            {/* COMPLIANCE AUDIT */}
            <div className="space-y-3">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-2">
                <span className="w-1 h-3.5 bg-primary rounded-full"></span>
                <span>Compliance Audit Rules</span>
              </label>
              
              <div className="space-y-2">
                {(config.validator_config?.checklist || []).map((item, i) => (
                  <div key={i} className="flex items-center gap-2.5 bg-surface border border-border p-3 rounded-xl text-xs font-medium text-text-primary shadow-2xs">
                    <CheckCircle2 size={15} className="text-primary shrink-0" />
                    <span className="flex-1">{item}</span>
                    <button 
                      type="button"
                      onClick={() => {
                        const next = config.validator_config.checklist.filter((_, idx) => idx !== i);
                        updateConfig({ validator_config: { ...config.validator_config, checklist: next } });
                      }} 
                      className="text-text-muted hover:text-red-600 transition-colors p-0.5 cursor-pointer"
                      title="Remove rule"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                
                <button 
                  type="button"
                  onClick={() => {
                    const newItem = prompt('New audit rule:');
                    if (newItem) {
                      const current = config.validator_config.checklist || [];
                      updateConfig({ validator_config: { ...config.validator_config, checklist: [...current, newItem] } });
                    }
                  }} 
                  className="w-full py-2.5 border border-dashed border-border rounded-xl text-xs font-semibold text-primary hover:bg-surface hover:border-primary/40 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add Compliance Rule</span>
                </button>
              </div>

              {/* VALIDATOR THRESHOLD */}
              <div className="mt-4 p-4 bg-surface rounded-xl border border-border space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-primary">Validator Precision Threshold</span>
                  <Badge variant="primary" size="sm">
                    {((config.validator_config?.min_score || 0.5) * 100).toFixed(0)}%
                  </Badge>
                </div>
                <input 
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={config.validator_config?.min_score || 0.5}
                  onChange={(e) => {
                    updateConfig({
                      validator_config: {
                        ...config.validator_config,
                        min_score: parseFloat(e.target.value)
                      }
                    });
                  }}
                  className="w-full h-1.5 bg-border rounded-lg appearance-none cursor-pointer accent-primary"
                />
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* ─── FOOTER ─── */}
      <div className="px-6 py-4 bg-surface border-t border-border flex items-center justify-between shrink-0">
        {onCancel && (
          <Button 
            type="button"
            variant="secondary"
            onClick={onCancel} 
            disabled={isSaving}
            className="rounded-xl px-5 py-2 text-xs font-medium"
          >
            Discard
          </Button>
        )}
        <Button 
          type="button"
          onClick={onConfirm}
          disabled={isSaving || !config.name?.trim()}
          className="rounded-xl px-6 py-2 text-xs font-semibold shadow-xs flex items-center gap-2 ml-auto"
        >
          {isSaving && <RefreshCw size={14} className="animate-spin" />}
          <span>{isSaving ? 'Saving Changes…' : isNew ? 'Confirm & Deploy Agent' : 'Save Changes'}</span>
        </Button>
      </div>
    </div>
  );
}
