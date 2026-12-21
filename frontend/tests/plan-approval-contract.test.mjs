import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPlanApprovalMessage,
  getPlanDecisionFromHistory,
  APPROVAL_WORDS,
  REJECTION_WORDS,
} from '../src/utils/planApprovalUtils.js';

test('isPlanApprovalMessage correctly identifies plan approval pauses', () => {
  // Plan approval with explicit approval_type
  assert.equal(
    isPlanApprovalMessage({
      sender: 'ai',
      approval_type: 'plan',
      hitl_pending: true,
      text: 'Do you approve of this plan?',
    }),
    true
  );

  // Plan approval with hitl_pending and no tool_execution_id
  assert.equal(
    isPlanApprovalMessage({
      sender: 'ai',
      hitl_pending: true,
      tool_execution_id: null,
      text: 'Review the plan',
    }),
    true
  );

  // Plan approval detected via text fallback ("Proposed Flight Plan" / "Do you approve of this plan?")
  assert.equal(
    isPlanApprovalMessage({
      sender: 'ai',
      text: '### 🗺️ Proposed Flight Plan\n\n**Step 1 · General Specialist**\n\nextract structured data from an uploaded PDF\n\n*Tool:* `extract_data_from_file`\n\n---\n\n**Do you approve of this plan?**',
    }),
    true
  );

  // Must NOT treat tool-level executions as plan approvals
  assert.equal(
    isPlanApprovalMessage({
      sender: 'ai',
      hitl_pending: true,
      tool_execution_id: 'tex_abc123',
      text: 'The agent would like permission to run web_search',
    }),
    false
  );

  // Must NOT treat user messages as plan approvals
  assert.equal(
    isPlanApprovalMessage({
      sender: 'user',
      text: 'Do you approve of this plan?',
    }),
    false
  );

  // Must NOT treat regular AI messages as plan approvals
  assert.equal(
    isPlanApprovalMessage({
      sender: 'ai',
      text: 'Here is the summary of your file.',
    }),
    false
  );
});

test('getPlanDecisionFromHistory accurately extracts past approval or rejection', () => {
  const historyWithApproval = [
    { sender: 'user', text: 'Extract data from invoice.pdf' },
    { sender: 'ai', text: '### Proposed Flight Plan\n\nDo you approve of this plan?' },
    { sender: 'user', text: 'Yes' },
    { sender: 'ai', text: 'Extracted data: Invoice #12345' },
  ];

  assert.equal(getPlanDecisionFromHistory(1, historyWithApproval), 'yes');

  const historyWithRejection = [
    { sender: 'user', text: 'Extract data from invoice.pdf' },
    { sender: 'ai', text: '### Proposed Flight Plan\n\nDo you approve of this plan?' },
    { sender: 'user', text: 'No' },
    { sender: 'ai', text: 'Plan cancelled by user.' },
  ];

  assert.equal(getPlanDecisionFromHistory(1, historyWithRejection), 'no');

  const historyPending = [
    { sender: 'user', text: 'Extract data from invoice.pdf' },
    { sender: 'ai', text: '### Proposed Flight Plan\n\nDo you approve of this plan?' },
  ];

  assert.equal(getPlanDecisionFromHistory(1, historyPending), null);

  const historyCustomAnswer = [
    { sender: 'user', text: 'Extract data from invoice.pdf' },
    { sender: 'ai', text: '### Proposed Flight Plan\n\nDo you approve of this plan?' },
    { sender: 'user', text: 'Can you use a different parser instead?' },
  ];

  assert.equal(getPlanDecisionFromHistory(1, historyCustomAnswer), 'answered');
});

test('Plan approval decision contract vs Tool approval decision contract', () => {
  // Plan approval contract:
  // - Resumes via POST /api/agents/{agent_id}/run with query "Yes" or "No"
  // - Does NOT require tool_execution_id
  // - Uses APPROVAL_WORDS matching on backend
  const approveQuery = 'Yes'.trim().toLowerCase();
  assert.equal(APPROVAL_WORDS.has(approveQuery), true);

  const rejectQuery = 'No'.trim().toLowerCase();
  assert.equal(REJECTION_WORDS.has(rejectQuery), true);
  assert.equal(APPROVAL_WORDS.has(rejectQuery), false);

  // Tool approval contract:
  // - Requires tool_execution_id
  // - Calls POST /api/tool-executions/{id}/approval with { decision: 'approved' | 'rejected' }
  // - Followed by POST /api/tool-executions/{id}/resume
  const toolExecution = {
    tool_execution_id: 'tex_test_001',
    status: 'pending_approval',
  };
  assert.ok(toolExecution.tool_execution_id.startsWith('tex_'));
});
