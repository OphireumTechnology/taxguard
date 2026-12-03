import type { ReviewerQueueItem, ReviewerSnapshot } from '../../types/reviewerDashboard';
import { ACCOUNTANT_STAGES } from './accountantDashboardModel';

export const REVIEWER_STAGES = ACCOUNTANT_STAGES;

export const REVIEW_FILTERS = [
  'Ready for Review',
  'All Assigned',
  'High Risk',
  'Returned',
  'Awaiting Approval',
  'Due Today',
  'Overdue',
] as const;

export const REVIEW_TABS = [
  'Overview',
  'Client Information',
  'Tax Return',
  'Federal Forms',
  'State Forms',
  'Workpapers',
  'Accounting',
  'Exceptions',
  'AI Findings',
  'Documents',
  'Approval',
  'Review Notes',
  'Audit / History',
] as const;

export function reviewFilter(r: ReviewerQueueItem, filter: string, today: string): boolean {
  const status = String(r.reviewStatus || '').toUpperCase();
  const due = r.dueDate ? r.dueDate.slice(0, 10) : '';
  switch (filter) {
    case 'All Assigned':
      return true;
    case 'Ready for Review':
      return ['READY_FOR_REVIEW', 'IN_REVIEW', 'PENDING_REVIEW'].includes(status) || r.activeStage === 6;
    case 'High Risk':
      return Boolean(r.highRisk);
    case 'Returned':
      return ['RETURNED', 'RETURNED_TO_PREPARER'].includes(status);
    case 'Awaiting Approval':
      return ['AWAITING_APPROVAL', 'PENDING_APPROVAL'].includes(status) || r.activeStage === 10;
    case 'Due Today':
      return Boolean(due) && due === today;
    case 'Overdue':
      return Boolean(due) && due < today;
    default:
      return true;
  }
}

export function reviewerDecisionBlock(
  snapshot: ReviewerSnapshot,
  selectedReturn: ReviewerSnapshot['returns'][number] | undefined,
  decision: 'APPROVE' | 'RETURN',
): string | null {
  if (!snapshot.decisionsAvailable) {
    return 'Durable reviewer decision storage is unavailable.';
  }
  if (!snapshot.independentReviewer) {
    return 'An assigned independent reviewer is required before recording a decision.';
  }
  if (!selectedReturn) {
    return 'Select a recorded return first.';
  }
  if (decision === 'APPROVE' && snapshot.case.openExceptions > 0) {
    return `${snapshot.case.openExceptions} open exception(s) remain unresolved.`;
  }
  const unresolvedCritical = (selectedReturn.diagnostics || []).some(
    (d) => !d.resolved && ['CRITICAL', 'ERROR', 'BLOCKING'].includes(String(d.severity || '').toUpperCase()),
  );
  if (decision === 'APPROVE' && unresolvedCritical) {
    return 'Unresolved critical diagnostics must be cleared before approval.';
  }
  return null;
}

export function recordedExtractionConfidence(val: unknown): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return 'Confidence not recorded';
  const pct = num <= 1 ? Math.round(num * 100) : Math.round(num);
  return `${pct}% recorded confidence`;
}
