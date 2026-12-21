import React, { useState, useEffect, useRef } from 'react';
import { ShieldAlert, Check, X, AlertTriangle, Loader2, Clock, Wrench } from 'lucide-react';
import { apiGetToolExecution } from '../../services/mcp.api';
import { useMcp } from '../../context/McpContext';
import MarkdownMessage from '../MarkdownMessage';

/**
 * Derive the user's decision from a backend tool-execution record.
 * - rejected                      -> 'rejected'
 * - approved and no longer pending -> 'approved' (resumed / completed)
 * - approved but still pending     -> null with `resumePending` (approval stored, resume not done)
 */
export function deriveApprovalState(execution) {
  const approvalStatus = String(execution?.approval?.status || '').toLowerCase();
  const status = String(execution?.status || '').toLowerCase();
  if (status === 'expired') return { decision: null, expired: true, resumePending: false };
  if (approvalStatus === 'rejected' || status === 'rejected') {
    return { decision: 'rejected', expired: false, resumePending: false };
  }
  if (approvalStatus === 'approved') {
    if (status === 'pending_approval') return { decision: null, expired: false, resumePending: true };
    return { decision: 'approved', expired: false, resumePending: false };
  }
  return { decision: null, expired: false, resumePending: false };
}

export default function ToolApprovalCard({
  executionId,
  question = '',
  initialToolName = '',
  onApprove,
  onReject,
  disabled = false,
}) {
  const { builderTools = [] } = useMcp();
  const [execution, setExecution] = useState(null);
  const [decision, setDecision] = useState(null); // confirmed by backend: 'approved' | 'rejected'
  const [submitting, setSubmitting] = useState(null); // 'approved' | 'rejected'
  const [error, setError] = useState(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    let isMounted = true;
    if (!executionId) return undefined;
    apiGetToolExecution(executionId)
      .then((data) => {
        if (isMounted) setExecution(data);
      })
      .catch((err) => {
        // Non-fatal: the card still works from the props supplied by the run response.
        console.warn('Failed to load tool execution metadata:', err?.message);
      });
    return () => {
      isMounted = false;
    };
  }, [executionId]);

  const derived = deriveApprovalState(execution);
  const effectiveDecision = decision || derived.decision;
  const isExpired = derived.expired;

  const toolId = execution?.tool_ref?.tool_id || initialToolName || '';
  const matchingCatalogTool = toolId
    ? builderTools.find((t) => t.name === toolId || t.capability_id === toolId || t.id === toolId)
    : null;
  const displayName =
    matchingCatalogTool?.display_name || matchingCatalogTool?.name || (toolId ? toolId.replace(/_/g, ' ') : '');

  const isBusy = Boolean(submitting) || disabled;
  const locked = Boolean(effectiveDecision) || isExpired;

  const submit = async (choice) => {
    if (submittingRef.current || locked || disabled) return;
    submittingRef.current = true;
    setSubmitting(choice);
    setError(null);
    try {
      if (choice === 'approved') {
        await onApprove?.(executionId);
      } else {
        await onReject?.(executionId);
      }
      // Only reached once the backend has confirmed the decision.
      setDecision(choice);
    } catch (err) {
      setError(err?.message || 'Could not submit your answer. Please try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };

  const answerLabel = effectiveDecision === 'approved' ? 'Yes' : 'No';
  const btnBase =
    'flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 disabled:cursor-not-allowed';

  return (
    <div className="mt-1 w-full max-w-xl space-y-2">
      <div
        className="card-prism space-y-4 p-5 text-left"
        role="group"
        aria-label="Agent Permission Required"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary-subtle text-primary flex items-center justify-center shrink-0 border border-border">
            <ShieldAlert size={16} />
          </div>
          <div>
            <div className="card-label !text-primary">
              Permission Required
            </div>
            <h4 className="text-xs font-semibold text-text-primary leading-tight flex items-center gap-1">
              <Wrench size={12} className="text-primary inline" />
              <span>Tool Execution Request</span>
            </h4>
          </div>
        </div>

        {question ? (
          <div className="text-sm text-text-primary leading-relaxed bg-surface-subtle p-3.5 rounded-xl border border-border">
            <MarkdownMessage content={question} />
          </div>
        ) : (
          <div className="text-sm text-text-primary leading-relaxed bg-surface-subtle/80 p-3.5 rounded-xl border border-border/60">
            The agent would like permission to perform this action. Do you want to proceed?
          </div>
        )}

        {displayName && (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary bg-surface-muted px-3 py-1 rounded-lg border border-border">
            <Wrench size={12} className="text-primary shrink-0" />
            <span>Action:</span>
            <span className="font-bold text-text-primary">{displayName}</span>
          </div>
        )}

        {derived.resumePending && !effectiveDecision && (
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800 font-medium">
            Your approval was recorded, but the agent has not resumed yet. Click Yes to continue.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium flex items-start gap-2 animate-in fade-in"
          >
            <AlertTriangle size={14} className="shrink-0 text-red-600 mt-0.5" />
            <div className="flex-1">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="ml-2 underline font-bold hover:text-red-900 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {isExpired && (
          <div className="p-3 bg-surface-muted border border-border rounded-xl text-xs text-text-muted font-medium flex items-center gap-2">
            <Clock size={14} className="shrink-0 text-text-muted" />
            <span>This permission request has expired. Please ask the agent again.</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
          <button
            type="button"
            onClick={() => submit('rejected')}
            disabled={isBusy || locked || derived.resumePending}
            aria-pressed={effectiveDecision === 'rejected'}
            className={`${btnBase} border ${
              effectiveDecision === 'rejected'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200/80 disabled:opacity-50'
            }`}
          >
            {submitting === 'rejected' ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
            No
          </button>
          <button
            type="button"
            onClick={() => submit('approved')}
            disabled={isBusy || locked}
            aria-pressed={effectiveDecision === 'approved'}
            className={`${btnBase} text-white ${
              effectiveDecision === 'approved'
                ? 'bg-emerald-700 shadow-xs'
                : 'bg-primary hover:bg-primary-hover shadow-xs shadow-primary/20 disabled:opacity-50'
            }`}
          >
            {submitting === 'approved' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            Yes
          </button>
        </div>
      </div>

      {effectiveDecision && (
        <div className="flex justify-end animate-in fade-in slide-in-from-bottom-1" data-testid="approval-answer">
          <div className="rounded-2xl rounded-tr-xs bg-primary text-white px-4 py-2 text-sm font-semibold shadow-xs">
            {answerLabel}
          </div>
        </div>
      )}
    </div>
  );
}
