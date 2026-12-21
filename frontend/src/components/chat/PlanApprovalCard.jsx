import React, { useState, useRef } from 'react';
import { ShieldAlert, Check, X, AlertTriangle, Loader2, GitBranch } from 'lucide-react';
import MarkdownMessage from '../MarkdownMessage';

/**
 * PlanApprovalCard renders a plan-level approval request in the Chat / Timeline view.
 * Unlike ToolApprovalCard (which operates on execution IDs via tool execution APIs),
 * plan approvals are resolved by resuming the agent execution turn with the user's
 * approval ("Yes") or rejection ("No") on the current conversation thread.
 *
 * @param {Object} props
 * @param {string} props.planText The full flight plan markdown text or question
 * @param {Array} [props.flightPlanSteps] Optional structured steps for additional context
 * @param {'yes'|'no'|null} [props.initialDecision] Recorded decision if loaded from history
 * @param {boolean} [props.showAnswerBadge] Whether to display a trailing user answer badge
 * @param {Function} props.onApprove Callback invoked when user confirms "Yes"
 * @param {Function} props.onReject Callback invoked when user confirms "No"
 * @param {boolean} [props.disabled] Whether controls are disabled (e.g. while processing)
 */
export default function PlanApprovalCard({
  planText = '',
  flightPlanSteps = [],
  initialDecision = null,
  showAnswerBadge = false,
  onApprove,
  onReject,
  disabled = false,
}) {
  const [decision, setDecision] = useState(initialDecision);
  const [submitting, setSubmitting] = useState(null); // 'yes' | 'no'
  const [error, setError] = useState(null);
  const submittingRef = useRef(false);

  const effectiveDecision = decision || initialDecision;
  const isBusy = Boolean(submitting) || disabled;
  const locked = Boolean(effectiveDecision);

  const submit = async (choice) => {
    if (submittingRef.current || locked || disabled) return;
    submittingRef.current = true;
    setSubmitting(choice);
    setError(null);
    try {
      if (choice === 'yes') {
        await onApprove?.();
      } else {
        await onReject?.();
      }
      setDecision(choice);
    } catch (err) {
      setError(err?.message || 'Could not submit your decision. Please try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };

  const answerLabel = effectiveDecision === 'yes' ? 'Yes' : 'No';
  const btnBase =
    'flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all active:scale-95 disabled:cursor-not-allowed';

  return (
    <div className="mt-1 w-full space-y-2" data-testid="plan-approval-card">
      <div
        className="card-prism space-y-4 p-5 text-left"
        role="group"
        aria-label="Agent Permission Required"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary-subtle text-primary flex items-center justify-center shrink-0 border border-border">
              <ShieldAlert size={16} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.15em] text-amber-800">
                Permission Required
              </div>
              <h4 className="text-xs font-semibold text-text-primary leading-tight flex items-center gap-1">
                <GitBranch size={12} className="text-primary inline" />
                <span>Proposed Flight Plan</span>
              </h4>
            </div>
          </div>

          {Array.isArray(flightPlanSteps) && flightPlanSteps.length > 0 && (
            <span className="shrink-0 text-[10px] font-semibold text-text-secondary bg-surface-muted px-2.5 py-0.5 rounded-full border border-border">
              {flightPlanSteps.length} step{flightPlanSteps.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        {planText && (
          <div className="text-sm text-text-primary leading-relaxed bg-surface-subtle/80 p-3.5 rounded-xl border border-border/60">
            <MarkdownMessage content={planText} />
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

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
          <div className="text-xs">
            {effectiveDecision === 'yes' && (
              <span
                data-testid="plan-approval-status"
                className="font-semibold text-emerald-700 inline-flex items-center gap-1.5 bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-200/80"
              >
                <Check size={14} className="text-emerald-600" />
                <span>Plan Approved</span>
              </span>
            )}
            {effectiveDecision === 'no' && (
              <span
                data-testid="plan-approval-status"
                className="font-semibold text-rose-700 inline-flex items-center gap-1.5 bg-rose-50 px-3 py-1 rounded-lg border border-rose-200/80"
              >
                <X size={14} className="text-rose-600" />
                <span>Plan Rejected</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="plan-approval-no"
              onClick={() => submit('no')}
              disabled={isBusy || locked}
              aria-pressed={effectiveDecision === 'no'}
              className={`${btnBase} border ${
                effectiveDecision === 'no'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200/80 disabled:opacity-50'
              }`}
            >
              {submitting === 'no' ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
              No
            </button>
            <button
              type="button"
              data-testid="plan-approval-yes"
              onClick={() => submit('yes')}
              disabled={isBusy || locked}
              aria-pressed={effectiveDecision === 'yes'}
              className={`${btnBase} text-white ${
                effectiveDecision === 'yes'
                  ? 'bg-emerald-700 shadow-xs'
                  : 'bg-primary hover:bg-primary-hover shadow-xs shadow-primary/20 disabled:opacity-50'
              }`}
            >
              {submitting === 'yes' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              Yes
            </button>
          </div>
        </div>
      </div>

      {effectiveDecision && showAnswerBadge && (
        <div className="flex justify-end animate-in fade-in slide-in-from-bottom-1" data-testid="plan-approval-answer">
          <div className="rounded-2xl rounded-tr-xs bg-primary text-white px-4 py-2 text-sm font-semibold shadow-xs">
            {answerLabel}
          </div>
        </div>
      )}
    </div>
  );
}
