import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAgent } from '../context/AgentContext';
import { useMcp } from '../context/McpContext';
import { 
  Sparkles, CheckCircle2, ArrowRight, ShieldCheck, AlertCircle, Bot,
  Upload, X, FileText, Paperclip, Loader2
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { Input, Textarea } from '../components/FormInputs';
import AnimationPopup from '../components/AnimationPopup';
import AgentDNAEditor from '../components/AgentDNAEditor';
import { apiCreateAgent, apiPreviewAgent, apiUploadFile, apiDeleteAgentFile } from '../services/api';

const STARTERS = [
  {
    name: 'Procurement Specialist',
    purpose: 'Collect vendor quotes, compare prices and lead times, and draft RFP emails to selected vendors for my approval.',
  },
  {
    name: 'Research Analyst',
    purpose: 'Search the web on a topic, summarize the most relevant findings with sources, and produce a short report.',
  },
  {
    name: 'Contract Reviewer',
    purpose: 'Read uploaded contracts, extract payment terms, dates and obligations, and flag clauses that need legal review.',
  },
];

export default function AgentBuilder() {
  const navigate = useNavigate();
  const { addAgent } = useAgent();
  const { builderTools = [], fetchBuilderTools } = useMcp();
  const [agentName, setAgentName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [showAnimation, setShowAnimation] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [error, setError] = useState('');

  // File upload state & toast
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [toast, setToast] = useState(null);
  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = (message, type = 'error') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type, id: Date.now() });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const handleFileChange = async (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (!selectedFiles.length) return;

    if (fileInputRef.current) fileInputRef.current.value = '';

    const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB in bytes
    const oversizedFile = selectedFiles.find(file => file.size > MAX_FILE_SIZE);

    if (oversizedFile) {
      showToast('Please select the file less than 50MB');
      return;
    }

    // Filter out files that are already attached by matching name and size
    const existingKeys = new Set(uploadedFiles.map(f => `${f.name}_${f.size}`));
    const filesToUpload = selectedFiles.filter(f => !existingKeys.has(`${f.name}_${f.size}`));

    if (!filesToUpload.length) {
      return;
    }

    setIsUploadingFiles(true);
    try {
      const response = await apiUploadFile(filesToUpload);
      const newFiles = (response?.files || []).map(f => ({
        file_id: f.file_id,
        name: f.filename || f.name,
        size: f.size_bytes || f.size || 0,
        content_type: f.content_type || '',
        index_status: f.index_status || 'queued',
      }));

      if (newFiles.length > 0) {
        setUploadedFiles(prev => [...prev, ...newFiles]);
      }

      if (response?.errors && response.errors.length > 0) {
        const errorDetail = response.errors.map(err => `${err.filename}: ${err.detail || err.code}`).join('; ');
        showToast(`Some files could not be processed: ${errorDetail}`);
      }
    } catch (err) {
      console.error('File upload failed:', err);
      showToast(err.message || 'File upload failed');
    } finally {
      setIsUploadingFiles(false);
    }
  };

  const handleRemoveFile = async (indexToRemove) => {
    const fileToRemove = uploadedFiles[indexToRemove];
    setUploadedFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));

    if (fileToRemove?.file_id) {
      try {
        await apiDeleteAgentFile(fileToRemove.file_id);
      } catch (err) {
        console.error('Failed to remove file from server:', err);
      }
    }
  };

  const handleClearAllFiles = async () => {
    const filesToDelete = [...uploadedFiles];
    setUploadedFiles([]);

    for (const f of filesToDelete) {
      if (f.file_id) {
        apiDeleteAgentFile(f.file_id).catch(err => {
          console.error(`Failed to delete file ${f.file_id}:`, err);
        });
      }
    }
  };

  // Workflow steps: 'form' -> 'review'
  const [step, setStep] = useState('form');
  const [previewBlueprint, setPreviewBlueprint] = useState(null);
  const [createdAgent, setCreatedAgent] = useState(null);

  useEffect(() => {
    if (builderTools.length === 0 && typeof fetchBuilderTools === 'function') {
      fetchBuilderTools().catch(() => {});
    }
  }, [builderTools.length, fetchBuilderTools]);

  const handlePreview = async () => {
    if (!agentName.trim()) {
      alert("Please enter an Agent Name first.");
      return;
    }

    setError('');
    setIsProcessing(true);

    try {
      let previewQuery = purpose || `General assistant named ${agentName}`;
      if (uploadedFiles.length > 0) {
        const fileNames = uploadedFiles.map(f => f.name).join(', ');
        previewQuery += `\n[Attached Knowledge Files: ${fileNames}]`;
      }

      const result = await apiPreviewAgent(
        previewQuery,
        agentName
      );
      const blueprintWithFiles = {
        ...(result.blueprint || {}),
        name: agentName,
        attached_file_ids: uploadedFiles.map(f => f.file_id).filter(Boolean),
        attached_files: uploadedFiles,
        supports_files: uploadedFiles.length > 0,
      };
      setPreviewBlueprint(blueprintWithFiles);
      setStep('review');
    } catch (err) {
      console.error('Failed to generate preview:', err);
      setError(err.message || 'Failed to generate agent preview.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFinalCreate = async () => {
    setError('');
    setIsProcessing(true);

    try {
      // Ensure we send the blueprint in the exact format the backend expects
      const finalBlueprint = { ...(previewBlueprint || {}) };
      const currentAttachedFiles = (finalBlueprint.attached_files && finalBlueprint.attached_files.length > 0)
        ? finalBlueprint.attached_files
        : uploadedFiles;
      const currentAttachedFileIds = (finalBlueprint.attached_file_ids && finalBlueprint.attached_file_ids.length > 0)
        ? finalBlueprint.attached_file_ids
        : currentAttachedFiles.map(f => f.file_id).filter(Boolean);

      if (currentAttachedFiles.length > 0) {
        finalBlueprint.supports_files = true;
        finalBlueprint.attached_files = currentAttachedFiles;
        finalBlueprint.attached_file_ids = currentAttachedFileIds;
        if (!finalBlueprint.config) finalBlueprint.config = {};
        finalBlueprint.config.file_ids = currentAttachedFileIds;
        finalBlueprint.config.attached_files = currentAttachedFiles;
      }

      // Build tool lookup map from builder catalog
      const catalogLookup = new Map();
      (builderTools || []).forEach(t => {
        const id = t.capability_id || t.id || t.name;
        const version = t.version || t.spec?.version || '1.0.0';
        if (id) catalogLookup.set(id, version);
        if (t.name) catalogLookup.set(t.name, version);
        if (t.capability_id) catalogLookup.set(t.capability_id, version);
        if (t.display_name) catalogLookup.set(t.display_name, version);
      });

      // Canonicalize tool IDs
      const rawTools = Array.isArray(finalBlueprint.tools) ? finalBlueprint.tools : [];
      const canonicalTools = [];
      const seenTools = new Set();
      
      for (const rawTool of rawTools) {
        if (!rawTool) continue;
        let toolId = String(rawTool).trim();
        const matchedTool = (builderTools || []).find(t => 
          t.capability_id === toolId || 
          t.id === toolId || 
          t.name === toolId || 
          t.display_name === toolId ||
          (t.name && t.name.toLowerCase() === toolId.toLowerCase())
        );
        if (matchedTool) {
          toolId = matchedTool.capability_id || matchedTool.id || matchedTool.name;
        }
        if (toolId && !seenTools.has(toolId)) {
          seenTools.add(toolId);
          canonicalTools.push(toolId);
        }
      }

      // Construct synchronized, unique tool_refs matching canonicalTools exactly
      const toolRefs = [];
      const seenRefIds = new Set();
      for (const toolId of canonicalTools) {
        if (seenRefIds.has(toolId)) continue;
        seenRefIds.add(toolId);
        
        let version = catalogLookup.get(toolId) || (
          Array.isArray(finalBlueprint.tool_refs)
            ? finalBlueprint.tool_refs.find(r => r.tool_id === toolId)?.version
            : null
        );
        
        if (!version && Array.isArray(finalBlueprint.tool_metadata)) {
          version = finalBlueprint.tool_metadata.find(m => (m.tool_id === toolId || m.name === toolId))?.version;
        }

        if (!version) {
          const matchedTool = (builderTools || []).find(t => (t.capability_id || t.id || t.name) === toolId);
          version = matchedTool?.version || matchedTool?.spec?.version || '1.0.0';
        }

        toolRefs.push({
          tool_id: toolId,
          version: version || '1.0.0',
        });
      }

      finalBlueprint.tools = canonicalTools;
      finalBlueprint.tool_refs = toolRefs;

      // Clean up crew_roles assigned_tools
      if (Array.isArray(finalBlueprint.crew_roles)) {
        finalBlueprint.crew_roles = finalBlueprint.crew_roles.map(role => ({
          ...role,
          assigned_tools: Array.from(new Set(
            (role.assigned_tools || [])
              .map(t => {
                const matched = (builderTools || []).find(bt => 
                  bt.capability_id === t || bt.id === t || bt.name === t || bt.display_name === t
                );
                return matched ? (matched.capability_id || matched.id || matched.name) : t;
              })
              .filter(t => seenTools.has(t))
          )),
        }));
      }

      // Clean up tool_governance
      if (finalBlueprint.tool_governance && typeof finalBlueprint.tool_governance === 'object') {
        const cleanedGovernance = {};
        for (const [key, policy] of Object.entries(finalBlueprint.tool_governance)) {
          if (seenTools.has(key)) {
            cleanedGovernance[key] = policy;
          }
        }
        finalBlueprint.tool_governance = cleanedGovernance;
      }

      const result = await apiCreateAgent(null, null, finalBlueprint);
      
      const blueprint = result.config || result.blueprint || previewBlueprint || {};
      const newAgentId = result.id || result._id || result.agent_id || blueprint.id;

      if (newAgentId && currentAttachedFiles.length > 0) {
        try {
          localStorage.setItem(`meridian_agent_files_${newAgentId}`, JSON.stringify(currentAttachedFiles));
          if (result.agent_id && result.agent_id !== newAgentId) {
            localStorage.setItem(`meridian_agent_files_${result.agent_id}`, JSON.stringify(currentAttachedFiles));
          }
        } catch (e) {
          console.warn('Failed to cache agent files in localStorage:', e);
        }
      }

      setCreatedAgent({
        id: newAgentId,
        agent_id: result.agent_id || result.id || result._id || blueprint.agent_id,
        name: result.name || blueprint.name || agentName,
        purpose: result.description || blueprint.user_intent || purpose || 'General assistance',
        capability: blueprint.domain || 'General',
        tone: 'Professional',
        status: result.status || 'Active',
        createdAt: result.created_at || new Date().toISOString(),
        interactions: 0,
        agent_kind: result.agent_kind || 'custom',
        understanding: blueprint.understanding || `Optimized AI role interpretation for ${agentName}.`,
        supports_files: currentAttachedFiles.length > 0,
        attached_files: currentAttachedFiles,
        attached_file_ids: currentAttachedFileIds,
        _blueprint: {
          ...blueprint,
          ...result,
          supports_files: currentAttachedFiles.length > 0,
          attached_files: currentAttachedFiles,
          attached_file_ids: currentAttachedFileIds,
        },
      });

      setShowAnimation(true);
    } catch (err) {
      console.error('Agent deployment failed:', err);
      setError(err.message || 'Failed to deploy agent.');
    } finally {
      setIsProcessing(false);
    }
  };

  const onAnimationComplete = () => {
    setShowAnimation(false);
    if (createdAgent) {
      addAgent(createdAgent);
    }
    navigate('/catalog');
  };

  if (step === 'review') {
    return (
      <div className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-surface animate-in fade-in duration-300">
        {showAnimation && <AnimationPopup onComplete={onAnimationComplete} agentName={createdAgent?.name} />}
        <AgentDNAEditor
          fullScreen
          config={previewBlueprint}
          isNew={true}
          onChange={setPreviewBlueprint}
          onCancel={() => setStep('form')}
          onConfirm={handleFinalCreate}
        />
      </div>
    );
  }

  return (
    <div className="min-h-full py-10 sm:py-14 px-4 sm:px-6 lg:px-8 flex items-center justify-center animate-in fade-in duration-500">
      {showAnimation && <AnimationPopup onComplete={onAnimationComplete} agentName={createdAgent?.name} />}

      {/* ── TOAST NOTIFICATION ── */}
      {toast && (
        <div className="fixed top-5 right-5 z-[100] flex items-center gap-3 ink bg-slate-900 text-white px-5 py-3.5 rounded-2xl shadow-2xl border border-white/10 animate-in slide-in-from-top-3 fade-in duration-300 max-w-sm pointer-events-auto">
          <div className="p-2 rounded-xl bg-red-500/20 text-red-400 shrink-0">
            <AlertCircle size={18} />
          </div>
          <div className="flex-1 pr-1">
            <p className="text-xs font-semibold leading-snug">{toast.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
      
      <div className="w-full max-w-3xl">
        {/* ─── MAIN BUILDER CARD ─────────────────────────────────────── */}
        <div className="bg-surface border border-border rounded-2xl p-6 sm:p-10 shadow-xs relative">
          
          {/* CARD HEADER: Title & Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-border">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-primary-light border border-primary/20 rounded-md text-[11px] font-semibold text-primary">
                <ShieldCheck size={13} />
                Step 1: Define Intent
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">Build Your AI Assistant</h1>
              <p className="text-xs sm:text-sm text-text-secondary max-w-lg leading-relaxed">
                Describe your assistant and its mission. We'll architect its multi-agent DNA for your review.
              </p>
            </div>
            
            {/* Top Action Buttons: Upload File & Generate DNA */}
            <div className="shrink-0 flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingFiles}
                className="rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xs flex items-center gap-2 border-border hover:border-primary/60 hover:bg-surface-subtle transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                title={isUploadingFiles ? "Uploading files..." : "Upload reference files (Max 50MB)"}
              >
                {isUploadingFiles ? (
                  <>
                    <Loader2 size={14} className="text-primary animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Upload size={14} className="text-primary" />
                    <span>Upload File</span>
                  </>
                )}
                {uploadedFiles.length > 0 && !isUploadingFiles && (
                  <span className="ml-1 px-1.5 py-0.5 bg-primary text-white rounded-full text-[10px] font-bold">
                    {uploadedFiles.length}
                  </span>
                )}
              </Button>
              <input
                type="file"
                multiple
                ref={fileInputRef}
                onChange={handleFileChange}
                className="hidden"
              />

              <Button 
                onClick={handlePreview} 
                disabled={isProcessing}
                className="rounded-xl px-5 py-2.5 text-xs font-semibold shadow-xs flex items-center gap-2"
              >
                <Sparkles size={14} />
                <span>{isProcessing ? 'Architecting...' : 'Generate DNA'}</span>
              </Button>
            </div>
          </div>

          {/* TOP SECTION: Attached Files Tray */}
          {uploadedFiles.length > 0 && (
            <div className="mb-6 p-4 bg-surface-subtle/80 border border-primary/20 rounded-xl space-y-2.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-text-primary flex items-center gap-1.5">
                  <Paperclip size={14} className="text-primary" />
                  <span>Attached Knowledge Files ({uploadedFiles.length})</span>
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-text-muted">Limit: 50MB per file</span>
                  <button
                    type="button"
                    onClick={handleClearAllFiles}
                    className="text-[11px] font-semibold text-text-muted hover:text-red-600 transition-colors cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {uploadedFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2.5 bg-surface border border-border rounded-xl text-xs hover:border-primary/40 transition-colors shadow-2xs group"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText size={16} className="text-primary shrink-0" />
                      <div className="truncate">
                        <p className="font-semibold text-text-primary truncate" title={file.name}>
                          {file.name}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] text-text-muted">
                          <span>{formatFileSize(file.size)}</span>
                          {file.index_status && (
                            <span className="capitalize px-1.5 py-0.5 bg-slate-100 rounded text-slate-600 font-medium text-[9px]">
                              {file.index_status}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(idx)}
                      className="p-1 rounded-lg text-text-muted hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                      title="Remove file"
                      aria-label={`Remove ${file.name}`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="mb-6 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
              <AlertCircle size={15} className="shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-6">
            {/* Starter templates, offered only while the form is untouched */}
            {!agentName && !purpose && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-text-muted">Start from</span>
                {STARTERS.map((starter) => (
                  <button
                    key={starter.name}
                    type="button"
                    onClick={() => {
                      setAgentName(starter.name);
                      setPurpose(starter.purpose);
                    }}
                    className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs text-text-secondary transition-colors hover:border-primary/50 hover:text-text-primary cursor-pointer"
                  >
                    {starter.name}
                  </button>
                ))}
              </div>
            )}

            {/* FIELD: Agent Name */}
            <div className="space-y-2">
              <label htmlFor="agentName" className="text-xs font-semibold text-text-primary flex items-center justify-between">
                <span>Agent Name</span>
                <span className="text-[11px] text-text-muted font-normal">Required</span>
              </label>
              <div className="relative group">
                <Input 
                  id="agentName"
                  placeholder="e.g. Procurement Specialist" 
                  value={agentName} 
                  onChange={(e) => setAgentName(e.target.value)} 
                  inputClassName="h-11 px-4 pr-10 text-sm font-medium rounded-xl border-border bg-surface focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all placeholder:text-text-muted"
                />
                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-primary transition-colors">
                  <CheckCircle2 size={16} />
                </div>
              </div>
            </div>

            {/* FIELD: Agent Instructions */}
            <div className="space-y-2">
              <label htmlFor="purpose" className="text-xs font-semibold text-text-primary flex items-center justify-between">
                <span>Agent Instructions & Mission</span>
                <span className="text-[11px] text-text-muted font-normal">Required</span>
              </label>
              <div className="relative">
                <Textarea 
                  id="purpose"
                  placeholder="Describe what this AI assistant should do, how it should behave, and what tasks it should help with. For example: 'A procurement agent that collects vendor quotes, compares prices, and sends RFP emails to selected vendors.'" 
                  value={purpose} 
                  onChange={(e) => setPurpose(e.target.value)} 
                  inputClassName="min-h-[180px] p-4 text-sm font-normal leading-relaxed rounded-xl border-border bg-surface focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all !resize-y placeholder:text-text-muted"
                />
              </div>
              <div className="flex items-center gap-2 pt-1 text-xs text-text-muted">
                <Sparkles size={12} className="text-primary shrink-0" />
                <span>Next Step: Review and customize the architected multi-agent workforce and tools.</span>
              </div>
            </div>
          </div>
        </div>
        
        {/* Subtle Footer Branding */}
        <div className="mt-8 flex items-center justify-center gap-3 opacity-30">
          <div className="h-px w-12 bg-slate-200"></div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-text-primary">
            Meridian – Nova Workspace Engine
          </p>
          <div className="h-px w-12 bg-slate-200"></div>
        </div>
      </div>
    </div>
  );
}
