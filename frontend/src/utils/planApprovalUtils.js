/**
 * Utilities for detecting, tracking, and restoring plan-level approval requests in chat/timeline.
 */

export const APPROVAL_WORDS = new Set([
  'yes',
  'approved',
  'ok',
  'go ahead',
  'approve',
  'confirm',
  'proceed',
  'y',
]);

export const REJECTION_WORDS = new Set([
  'no',
  'reject',
  'rejected',
  'deny',
  'stop',
  'cancel',
  'n',
]);

/**
 * Checks if a chat message represents a plan-level approval request.
 * Plan approvals are explicitly distinct from tool-level executions (which carry tool_execution_id).
 */
export function isPlanApprovalMessage(msg) {
  if (!msg || msg.sender !== 'ai') return false;
  // If a tool_execution_id is present, it's a tool-level approval, not plan approval
  if (msg.tool_execution_id) return false;
  if (msg.approval_type === 'plan') return true;
  if (msg.hitl_pending && !msg.tool_execution_id) return true;
  const text = typeof msg.text === 'string' ? msg.text : '';
  if (text.includes('Do you approve of this plan?') || text.includes('Proposed Flight Plan')) {
    return true;
  }
  return false;
}

/**
 * Derives whether a historical plan approval request was subsequently answered
 * by the user in the conversation thread.
 *
 * @param {number} index Index of the AI plan-approval message
 * @param {Array} messages Array of messages in the active chat
 * @returns {'yes'|'no'|'answered'|null}
 */
export function getPlanDecisionFromHistory(index, messages = []) {
  if (!Array.isArray(messages) || index < 0 || index >= messages.length) return null;
  for (let j = index + 1; j < messages.length; j++) {
    const nextMsg = messages[j];
    if (nextMsg?.sender === 'user') {
      const txt = (nextMsg.text || '').trim().toLowerCase();
      if (APPROVAL_WORDS.has(txt)) {
        return 'yes';
      }
      if (REJECTION_WORDS.has(txt)) {
        return 'no';
      }
      return 'answered';
    }
  }
  return null;
}
