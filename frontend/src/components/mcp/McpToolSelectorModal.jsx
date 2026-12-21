import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X, Wrench, AlertTriangle, Loader2, Search, Check, Square, CheckSquare,
  Info, ShieldAlert, RefreshCw,
} from 'lucide-react';
import Button from '../Button';
import MicrosoftSetupPanel from './MicrosoftSetupPanel';
import Badge from '../Badge';
import { useMcp } from '../../context/McpContext';
import { apiGetDiscoveredMcpTools } from '../../services/api';

/**
 * Update the tool selection of an EXISTING MCP connection.
 *
 * - Discovery: GET /api/mcp/connections/{id}/{version}/discovered-tools
 *   (remote tools + which ones are currently enabled on the saved version)
 * - Save: McpContext.updateConnectionTools -> versioned update flow (never the
 *   create-connection endpoint). The complete desired selection is sent because the
 *   backend successor version starts with an empty allow-list.
 */
export default function McpToolSelectorModal({
  isOpen,
  onClose,
  connection,
  onSuccess = null,
}) {
  const { updateConnectionTools } = useMcp();

  const [tools, setTools] = useState([]);
  // Names enabled on the saved (backend) version, as reported by discovery.
  const [savedSelection, setSavedSelection] = useState(new Set());
  // Names missing from the latest discovery although previously enabled.
  const [unavailableNames, setUnavailableNames] = useState([]);
  const [selectedTools, setSelectedTools] = useState(new Set());
  const [search, setSearch] = useState('');
  const [isLoadingTools, setIsLoadingTools] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savingStatus, setSavingStatus] = useState('');
  const [error, setError] = useState('');

  const savingRef = useRef(false);
  const draftVersionRef = useRef(null);
  const loadSeqRef = useRef(0);

  const connectionId = connection?.connection_id;
  const version = connection?.version;
  // Keep a stable snapshot of what was shown, so context refreshes don't reset edits.
  const connectionRef = useRef(connection);
  connectionRef.current = connection;

  // ─── Load discovered tools (stale responses are ignored) ─────
  const loadTools = useCallback(async () => {
    if (!connectionId || !version) return;
    const seq = ++loadSeqRef.current;
    setLoadError('');
    setError('');
    setIsLoadingTools(true);
    try {
      const result = await apiGetDiscoveredMcpTools(connectionId, version);
      if (seq !== loadSeqRef.current) return;

      const discovered = result.tools;
      const discoveredNames = new Set(discovered.map((t) => t.name));
      const saved = new Set(discovered.filter((t) => t.selected).map((t) => t.name));
      const recorded = connectionRef.current?.allowed_tool_names || [];

      setTools(discovered);
      setSavedSelection(saved);
      setSelectedTools(new Set(saved));
      setUnavailableNames(recorded.filter((name) => !discoveredNames.has(name)));
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      // Preserve the error; never present a failed discovery as "no tools".
      setTools([]);
      setSavedSelection(new Set());
      setSelectedTools(new Set());
      setUnavailableNames([]);
      setLoadError(err?.message || 'Could not discover tools for this connection.');
    } finally {
      if (seq === loadSeqRef.current) setIsLoadingTools(false);
    }
  }, [connectionId, version]);

  useEffect(() => {
    if (!isOpen || !connectionId) return undefined;
    setSearch('');
    loadTools();
    return () => {
      // Invalidate in-flight loads when closing or switching connection.
      loadSeqRef.current += 1;
    };
  }, [isOpen, connectionId, version, loadTools]);

  if (!isOpen || !connection) return null;

  // ─── Derived state ───────────────────────────────────────────
  const filteredTools = tools.filter((t) => {
    const term = search.toLowerCase();
    return (
      (t.name || '').toLowerCase().includes(term) ||
      (t.description || '').toLowerCase().includes(term)
    );
  });

  const addedNames = [...selectedTools].filter((n) => !savedSelection.has(n));
  const removedNames = [...savedSelection].filter((n) => !selectedTools.has(n));
  const hasChanges = addedNames.length > 0 || removedNames.length > 0;
  const hasZeroSelected = selectedTools.size === 0;
  const canSubmit = !isSaving && !isLoadingTools && !loadError && hasChanges && !hasZeroSelected;

  // ─── Selection handlers ──────────────────────────────────────
  const toggleTool = (toolName) => {
    if (isSaving) return;
    setSelectedTools((prev) => {
      const next = new Set(prev);
      if (next.has(toolName)) next.delete(toolName);
      else next.add(toolName);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (isSaving) return;
    setSelectedTools(new Set(tools.map((t) => t.name)));
  };

  const handleReset = () => {
    if (isSaving) return;
    setSelectedTools(new Set(savedSelection));
  };

  // ─── Save (Update) ───────────────────────────────────────────
  const handleSave = async () => {
    if (savingRef.current || !canSubmit) return;
    savingRef.current = true;
    setError('');
    setIsSaving(true);
    setSavingStatus('Validating connection...');

    const names = Array.from(selectedTools);
    try {
      const result = await updateConnectionTools(connection, names, {
        draftVersion: draftVersionRef.current,
        onProgress: ({ message }) => {
          if (message) setSavingStatus(message);
        },
      });
      draftVersionRef.current = null;
      // Only reached when the backend confirmed the update.
      if (onSuccess) {
        onSuccess({
          toolNames: names,
          added: addedNames.length,
          removed: removedNames.length,
          version: result?.createdVersion || version,
        });
      }
      onClose();
    } catch (err) {
      console.error('Failed to update MCP tools:', err);
      if (err?.draftVersion) {
        draftVersionRef.current = err.draftVersion;
      }
      // Selection state is intentionally left untouched so the user can retry.
      setError(err?.message || 'Failed to update tools. Your selection has been kept; please try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
      setSavingStatus('');
    }
  };

  const handleClose = () => {
    if (isSaving) return;
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-surface rounded-3xl max-w-2xl w-full border border-border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* ─── Modal Header ───────────────────────────────────────── */}
        <div className="px-8 py-6 border-b border-border/80 flex items-center justify-between bg-section-bg/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center text-primary font-black">
              <Wrench size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-text-primary tracking-tight">
                Update Tools — {connection.name}
              </h3>
              <p className="text-xs text-text-secondary font-medium">
                Enable additional tools or turn off tools your agents no longer need.
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isSaving}
            className="p-2 text-text-secondary hover:text-text-primary hover:bg-surface rounded-xl transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* ─── Modal Body ─────────────────────────────────────────── */}
        <div className="p-8 overflow-y-auto space-y-6 flex-1">
          <MicrosoftSetupPanel connection={connection} />
          {error && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium flex items-start gap-3">
              <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{error}</div>
              <button onClick={() => setError('')} className="text-red-500 hover:text-red-700">
                <X size={14} />
              </button>
            </div>
          )}

          {unavailableNames.length > 0 && !isLoadingTools && !loadError && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-start gap-2.5">
              <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <span>
                {unavailableNames.length} previously enabled {unavailableNames.length === 1 ? 'tool is' : 'tools are'} no
                longer offered by the server ({unavailableNames.join(', ')}) and cannot be carried over.
              </span>
            </div>
          )}

          {hasZeroSelected && !isLoadingTools && !loadError && tools.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-center gap-2.5">
              <Info size={16} className="text-amber-600 shrink-0" />
              <span>Keep at least one tool enabled. A connection cannot be saved with no tools.</span>
            </div>
          )}

          {/* Controls Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input
                type="text"
                placeholder="Search tools by name or description..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-section-bg/50 border border-border/80 rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none transition-all"
              />
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={handleSelectAll}
                disabled={isSaving || tools.length === 0}
                className="text-[11px] font-bold text-primary hover:underline px-2 py-1 disabled:opacity-40"
              >
                Select All
              </button>
              <span className="text-border">|</span>
              <button
                type="button"
                onClick={handleReset}
                disabled={isSaving || !hasChanges}
                className="text-[11px] font-bold text-text-secondary hover:underline px-2 py-1 disabled:opacity-40"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Tools List */}
          {isLoadingTools ? (
            <div className="py-12 text-center space-y-3">
              <Loader2 size={24} className="animate-spin text-primary mx-auto" />
              <p className="text-xs font-medium text-text-secondary">
                Retrieving tools from the MCP server...
              </p>
            </div>
          ) : loadError ? (
            <div className="p-6 bg-red-50 rounded-2xl text-center border border-red-200 space-y-3">
              <AlertTriangle size={24} className="text-red-600 mx-auto" />
              <h4 className="text-sm font-bold text-red-800">Could not load tools</h4>
              <p className="text-xs text-red-700 max-w-sm mx-auto font-medium leading-relaxed">{loadError}</p>
              <Button
                variant="secondary"
                onClick={loadTools}
                className="text-xs font-bold rounded-xl bg-surface inline-flex items-center gap-1.5"
              >
                <RefreshCw size={12} /> Retry
              </Button>
            </div>
          ) : tools.length === 0 ? (
            <div className="p-8 bg-section-bg rounded-2xl text-center border border-border/60 space-y-2">
              <Info size={24} className="text-text-secondary/60 mx-auto" />
              <h4 className="text-sm font-bold text-text-primary">No tools exposed by this server</h4>
              <p className="text-xs text-text-secondary max-w-sm mx-auto font-medium">
                The MCP server responded but did not list any tools. Use Validate to check connectivity.
              </p>
            </div>
          ) : filteredTools.length === 0 ? (
            <div className="p-8 bg-section-bg rounded-2xl text-center border border-border/60">
              <p className="text-xs text-text-secondary font-medium">No tools match your search criteria.</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1 custom-scrollbar">
              {filteredTools.map((tool) => {
                const isSelected = selectedTools.has(tool.name);
                const wasSaved = savedSelection.has(tool.name);
                const isNewlyAdded = isSelected && !wasSaved;
                const isBeingRemoved = !isSelected && wasSaved;

                return (
                  <div
                    key={tool.name}
                    onClick={() => toggleTool(tool.name)}
                    className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 select-none ${
                      isSaving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                    } ${
                      isSelected
                        ? 'bg-primary/5 border-primary/40 shadow-xs'
                        : 'bg-surface border-border/70 hover:border-border hover:bg-gray-50/50'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0 text-primary">
                      {isSelected ? (
                        <CheckSquare size={18} className="text-primary fill-primary/10" />
                      ) : (
                        <Square size={18} className="text-text-secondary/40" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-text-primary truncate">
                          {tool.name}
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {wasSaved && !isBeingRemoved && (
                            <Badge variant="success" className="text-[9px] uppercase font-black tracking-wider">
                              Enabled
                            </Badge>
                          )}
                          {isNewlyAdded && (
                            <Badge variant="primary" className="text-[9px] uppercase font-black tracking-wider">
                              Will enable
                            </Badge>
                          )}
                          {isBeingRemoved && (
                            <Badge variant="warning" className="text-[9px] uppercase font-black tracking-wider">
                              Will disable
                            </Badge>
                          )}
                          {!wasSaved && !isNewlyAdded && (
                            <Badge variant="default" className="text-[9px] uppercase font-black tracking-wider">
                              Discovered
                            </Badge>
                          )}

                          {tool.risk_level && (
                            <Badge
                              variant={
                                tool.risk_level === 'destructive'
                                  ? 'danger'
                                  : tool.risk_level === 'write'
                                  ? 'warning'
                                  : 'default'
                              }
                              className="text-[9px] uppercase font-black tracking-wider"
                            >
                              {tool.risk_level}
                            </Badge>
                          )}

                          {tool.requires_approval && (
                            <Badge
                              variant="danger"
                              className="text-[9px] uppercase font-black tracking-wider flex items-center gap-1"
                            >
                              <ShieldAlert size={10} />
                              <span>Approval Required</span>
                            </Badge>
                          )}
                        </div>
                      </div>

                      {tool.description && (
                        <p className="text-xs text-text-secondary leading-relaxed">{tool.description}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ─── Modal Footer ───────────────────────────────────────── */}
        <div className="px-8 py-5 border-t border-border/80 bg-section-bg/40 flex items-center justify-between gap-3">
          <div className="text-xs font-bold text-text-secondary">
            Enabled: <span className="text-text-primary">{selectedTools.size}</span> of {tools.length}
            {hasChanges && (
              <span className="ml-2 font-medium text-primary">
                (+{addedNames.length} / −{removedNames.length})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={handleClose}
              disabled={isSaving}
              className="text-xs font-bold rounded-xl bg-surface"
            >
              Cancel
            </Button>

            <Button
              variant="primary"
              onClick={handleSave}
              disabled={!canSubmit}
              className="text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-primary/10 disabled:opacity-50 disabled:cursor-not-allowed"
              title={
                hasZeroSelected
                  ? 'Keep at least 1 tool enabled'
                  : !hasChanges
                  ? 'No changes to update'
                  : 'Update tools'
              }
            >
              {isSaving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>{savingStatus || 'Updating...'}</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>Update</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
