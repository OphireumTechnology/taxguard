import { a10ComparisonKey, validA10Principal } from '../../../../shared/a10ReviewHistory';
import { RENEWAL_ROLES, renewalPlan } from '../renewalPlan';
import { reviewRecordedArchive, validateArchiveSnapshot } from '../a49RecordedArchive';
import { ARCHIVE_ROLES, archiveChecklist } from '../archiveChecklist';
import { ACCOUNTING_ROLES, reconcilePayments } from '../paymentProposal';
import { billingDraft, BILLING_ROLES } from '../billingDraft';
import { reviewRecordedBilling } from '../a47RecordedBilling';
import { paymentInvoiceSelection, reviewRecordedPayments } from '../a48RecordedPayments';
import { deadlineDraft } from '../deadlineDraft';
import { taskProposal } from '../taskProposal';
import { appointmentOptions } from '../appointmentOptions';
import { clientDraft } from '../clientDraft';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch5PracticeOperations.ts';



/** A43: Client Communication Agent — drafts structured client outreach; NEVER sends external messages. */
export function runA43ClientCommunication(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      (payload.recipient_client_id !== undefined && payload.recipient_client_id !== scope.client_id) ||
      !validA10Principal(scope.client_id) || actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !OPS_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('COMMUNICATION_SCOPE_DENIED', 403);
  if (typeof payload.topic !== 'string' || !payload.topic.trim())
    throw new WorkforceError('COMMUNICATION_TOPIC_REQUIRED', 400);
  let draft: ReturnType<typeof clientDraft>;
  try { draft = clientDraft(payload, scope.tax_year); }
  catch { throw new WorkforceError('COMMUNICATION_INVALID_INPUT', 400); }
  const { topic, draftBody, template, checklist } = draft;
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Drafted client communication for "${topic}". Outbound transmission is blocked pending staff authorization.`,
    findings: [
      {
        code: 'CLIENT_MESSAGE_DRAFT_CREATED',
        severity: 'INFO',
        summary: 'Draft message ready for staff review; external messaging remains strictly human-authorized.',
        evidence_source_ids: [],
        recommended_human_action: 'Staff must review, edit if necessary, and send via the authorized Communications module.',
      },
    ],
    structured_data: {
      topic,
      draft_message: draftBody, template, recipient_role: 'client', recipient_checklist: checklist,
      outbound_sent: false,
      external_submission_allowed: false,
    },
  };
}

/** A44: Appointment Agent — proposes scheduling slots & agenda; enforces OV-05 (staff approves, never client). */
export function runA44Appointment(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !OPS_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('APPOINTMENT_SCOPE_DENIED', 403);
  if (!Array.isArray(payload.preferred_slots_iso) || !payload.preferred_slots_iso.length)
    throw new WorkforceError('APPOINTMENT_SLOTS_REQUIRED', 400);
  let options: ReturnType<typeof appointmentOptions>;
  try { options = appointmentOptions(payload); }
  catch { throw new WorkforceError('APPOINTMENT_INVALID_INPUT', 400); }
  const { slots: preferredSlots, purpose, duration, excluded, next } = options;
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Proposed ${preferredSlots.length} appointment option(s) for "${purpose}". Per OV-05, staff confirmation is required.`,
    findings: [
      {
        code: 'APPOINTMENT_PROPOSAL_CREATED',
        severity: 'INFO',
        summary: `Candidate slots: ${preferredSlots.join(', ') || 'none, request new preferences'}. Calendar booking requires staff authorization (OV-05).`,
        evidence_source_ids: [],
        authority_citations: ['TaxGuard OV-05 (Staff Review Required; Client Cannot Approve AI Work)'],
        recommended_human_action: 'Staff confirms calendar availability and books appointment via Scheduling.',
      },
    ],
    structured_data: {
      meeting_purpose: purpose,
      candidate_slots: preferredSlots,
      duration_minutes: duration, buffer_before_minutes: options.before, buffer_after_minutes: options.after, excluded, next, availability_verified: false, calendar_booked: false,
    },
    authority_citations: ['TaxGuard OV-05'],
  };
}

/** A45: Task Agent — proposes policy-controlled workflow tasks without mutating task store autonomously. */
export function runA45TaskProposal(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      (payload.task_kind !== undefined && caseRecord.active_stage !== ctx.workflow_stage) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !OPS_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('TASK_SCOPE_DENIED', 403);
  let proposal: ReturnType<typeof taskProposal>;
  try {
    proposal = taskProposal(payload, {
      tenantId: scope.tenant_id, clientId: scope.client_id, taxCaseId: scope.tax_case_id,
      taxYear: scope.tax_year, workflowStage: ctx.workflow_stage,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'TASK_TITLE_REQUIRED')
      throw new WorkforceError('TASK_TITLE_REQUIRED', 400);
    throw new WorkforceError('TASK_INVALID_INPUT', 400);
  }
  const { title, dueDate, assigneeRole, key, provenance } = proposal;
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Proposed workflow task "${title}" for role ${assigneeRole}. Policy-controlled human confirmation required.`,
    findings: [
      {
        code: 'WORKFLOW_TASK_PROPOSED',
        severity: 'INFO',
        summary: `Draft task "${title}" (due ${dueDate ?? 'unscheduled'}) queued for staff confirmation.`,
        evidence_source_ids: [],
        recommended_human_action: 'Staff/manager approves and creates task in Practice Operations.',
      },
    ],
    structured_data: {
      task_title: title,
      assignee_role: assigneeRole,
      due_date: dueDate,
      deduplication_key: key, provenance, task_persisted_authoritatively: false,
    },
  };
}

/** A46: Deadline Agent — computes statutory federal filing/extension deadlines and days-remaining SLA alerts. */
export function runA46Deadline(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !OPS_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('DEADLINE_SCOPE_DENIED', 403);
  let draft: ReturnType<typeof deadlineDraft>;
  try { draft = deadlineDraft(payload, scope.tax_year); }
  catch { throw new WorkforceError('DEADLINE_INVALID_INPUT', 400); }
  const { entityType, primary, extension, details } = draft;
  const version = payload.calendar_document_version;
  const refs: string[] = [];
  if (version !== undefined) {
    if (details.estimated || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)
      throw new WorkforceError('DEADLINE_INVALID_INPUT', 400);
    const rows = ctx.evidence.filter(row => typeof row.source_id === 'string' &&
      row.source_id.toLowerCase() === details.source.toLowerCase());
    const row = rows[0];
    if (!row || rows.length !== 1 || row.source_id !== details.source || row.document_version !== version ||
        row.tenant_id !== scope.tenant_id || row.client_id !== scope.client_id ||
        row.tax_case_id !== scope.tax_case_id || row.tax_year !== scope.tax_year ||
        row.document_status !== 'VERIFIED' || row.quarantine_status !== 'CLEAN')
      throw new WorkforceError('DEADLINE_SOURCE_UNAVAILABLE', 403);
    refs.push(row.source_id);
  }
  // Filing does not settle payment. Retain the filing date for reconciliation.
  const filed = caseRecord.status === 'FILED';
  const alerts = details.alerts.map(item => filed && item.kind === 'FILING'
    ? { ...item, state: 'FILED' } : item);
  const urgent = alerts.some(item => item.state !== 'FILED' && item.days <= 14);
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Unverified ${entityType} deadline draft as of ${details.as_of_date}. Check calendar and case status.`,
    findings: alerts.map(item => item.state === 'FILED' ? {
      code: 'DEADLINE_FILING_RECORDED', severity: 'INFO' as const,
      summary: 'Case marked filed. Confirm acceptance and review payment separately.',
      evidence_source_ids: refs, recommended_human_action: 'Reconcile the filing receipt.',
    } : ({
      code: item.days <= 14 ? 'DEADLINE_ESCALATION_WINDOW' : 'DEADLINE_TRACKED_ADVISORY',
      severity: item.days <= 14 ? 'HIGH' as const : 'INFO' as const,
      summary: `${item.kind} ${item.due} — ${item.state} if outstanding.`,
      evidence_source_ids: refs,
      recommended_human_action: details.assumption,
    })),
    structured_data: { ...details, alerts, calendar_document_version: (version as number | undefined) ?? null,
      entity_type: entityType, primary_deadline: primary,
      extension_deadline: extension, days_remaining: details.alerts.find(a => a.kind === 'FILING')!.days,
      escalation_triggered: urgent },
  };
}

/** A47: Billing Agent — computes invoice fee summary in integer cents; NEVER issues invoices or charges payments (OV-10). */
export function runA47Billing(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !BILLING_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('BILLING_SCOPE_DENIED', 403);
  let draft: ReturnType<typeof billingDraft>;
  try { draft = billingDraft(payload); }
  catch (error) {
    throw new WorkforceError(error instanceof Error && error.message === 'BILLING_LINE_ITEMS_REQUIRED'
      ? 'BILLING_LINE_ITEMS_REQUIRED' : 'BILLING_INVALID_LINE_ITEM', 400);
  }
  const { total, items, checks } = draft;
  const recorded = reviewRecordedBilling(caseRecord.recordedBilling ?? null, draft);
  const referral = draft.referral || recorded.recorded_billing_blockers.length > 0;
  const summary = `Caller draft total ${total} cents; billing review requires correction: ${[...checks.exceptions, ...recorded.recorded_billing_blockers].join(', ')}.`;
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: referral ? 'BILLING_EXCEPTION' : 'INVOICE_DRAFT_PREPARED',
      severity: referral ? 'HIGH' : 'INFO', summary, evidence_source_ids: [],
      authority_citations: ['TaxGuard OV-10 (Live Payments Disabled)'],
      recommended_human_action: 'Verify against engagement records and resolve discrepancies before issuing.',
    }],
    structured_data: { ...checks, ...recorded, line_items: items, subtotal_cents: total,
      exception_referral: referral, invoice_issued: false, payment_charged: false },
    authority_citations: ['TaxGuard OV-10'],
  };
}

/** A48: Payment Reconciliation Agent — matches recorded payment receipts to invoice balances in integer cents. */
export function runA48PaymentReconciliation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !ACCOUNTING_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('PAYMENT_SCOPE_DENIED', 403);
  const selection = paymentInvoiceSelection(payload);
  const hasPreview = ['invoice_total_cents', 'payments_received_cents', 'payments', 'invoice_currency'].some(k => payload[k] !== undefined);
  let result: ReturnType<typeof reconcilePayments> | null = null;
  if (hasPreview || selection === null) {
    try { result = reconcilePayments(payload, scope); }
    catch (error) {
      if (error instanceof Error && error.message === 'PAYMENT_SCOPE_DENIED')
        throw new WorkforceError('PAYMENT_SCOPE_DENIED', 403);
      throw new WorkforceError('PAYMENT_RECON_INVALID_AMOUNTS', 400);
    }
  }
  const recorded = reviewRecordedPayments(caseRecord.recordedPayments ?? null, result, payload);
  const summary = recorded.recorded_acknowledgement_allowed
    ? `Recorded internal balance ${recorded.recorded_remaining_balance_cents} cents; independent accounting review required.`
    : `Recorded reconciliation requires review: ${recorded.recorded_reconciliation_blockers.join(', ')}.`;
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: recorded.recorded_acknowledgement_allowed ? 'PAYMENT_RECORDS_BALANCED' : 'PAYMENT_RECORDED_REVIEW_REQUIRED',
      severity: recorded.recorded_acknowledgement_allowed ? 'INFO' : 'HIGH', summary, evidence_source_ids: [],
      recommended_human_action: 'Review recorded internal ledger entries. Do not interpret this as external settlement or post money.',
    }],
    structured_data: { ...result?.details, ...recorded, caller_preview_only: result !== null,
      invoice_total_cents: result?.invoiceTotal ?? null, payments_received_cents: result?.received ?? null,
      remaining_balance_cents: result?.balance ?? null, reconciliation_state: result?.state ?? null,
      settlement_verified: false, posted: false, refund_or_adjustment_posted: false },
  };
}

/** A49: Archive Agent — checks statutory retention package completeness before case archival. */
export function runA49Archive(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !ARCHIVE_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('ARCHIVE_SCOPE_DENIED', 403);
  let result: ReturnType<typeof archiveChecklist>;
  try { result = archiveChecklist(payload); }
  catch { throw new WorkforceError('ARCHIVE_INVALID_INPUT', 400); }
  const { checks, missing, category } = result;
  const candidates = ctx.evidence.filter(e => e.tenant_id === scope.tenant_id && e.client_id === scope.client_id &&
    e.tax_case_id === scope.tax_case_id && e.tax_year === scope.tax_year &&
    ['FINAL_RETURN', 'FINAL_RETURN_COPY', 'SIGNED_RETURN_PDF'].includes(e.document_type?.toUpperCase() ?? ''));
  const doc = candidates.length === 1 ? candidates[0] : undefined;
  const unique = doc && validA10Principal(doc.source_id) && validA10Principal(doc.document_record_id) &&
    !ctx.evidence.some(other => other !== doc && (
      (typeof other.source_id === 'string' && a10ComparisonKey(other.source_id) === a10ComparisonKey(doc.source_id)) ||
      (typeof other.document_record_id === 'string' &&
        a10ComparisonKey(other.document_record_id) === a10ComparisonKey(doc.document_record_id!))));
  const expected = result.expected;
  const changed = expected && unique && (expected.source_id !== doc.source_id ||
    expected.document_version !== doc.document_version || expected.source_hash !== doc.source_hash ||
    expected.document_record_id !== doc.document_record_id);
  if (changed) missing.push('refresh_final_return_review');
  const pin = doc && unique && !changed && checks.final_return_copy && doc.document_status === 'VERIFIED' &&
    doc.quarantine_status === 'CLEAN' && Number.isSafeInteger(doc.document_version) && doc.document_version > 0 &&
    validA10Principal(doc.source_hash)
    ? { source_id: doc.source_id, document_version: doc.document_version,
        document_record_id: doc.document_record_id, source_hash: doc.source_hash } : null;
  if (!pin) missing.push('verified_final_return');
  const recorded = reviewRecordedArchive(validateArchiveSnapshot(caseRecord.recordedArchive ?? null,caseRecord));
  const missingRecorded = caseRecord.recordedArchive !== undefined && recorded.recorded_archive_blockers.length > 0;
  const summary = (missing.length ? 'Archive blocked by ' + missing.join(', ') :
    'Checklist supplied. Staff must verify retention policy and supporting records before archive lock.') +
    (caseRecord.recordedArchive === undefined ? '' : missingRecorded
      ? ' Recorded evidence: ' + recorded.recorded_archive_blockers.join(', ') + '.'
      : ' Recorded case-file comparison passed; acknowledgement does not authorize archival.');
  return {
    status: missing.length || missingRecorded ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED', summary,
    findings: [{
      code: missing.length || missingRecorded ? 'ARCHIVE_PACKAGE_INCOMPLETE' : 'ARCHIVE_REVIEW_REQUIRED',
      severity: missing.length || missingRecorded ? 'WARNING' : 'INFO', summary,
      evidence_source_ids: pin ? [pin.source_id] : [],
      recommended_human_action: 'Confirm retention category, final return version and sealed audit trail.',
    }],
    structured_data: { checks, missing_artifacts: missing, retention_category: category,
      final_return_pin: pin, prior_pin_matched: expected ? Boolean(pin) : null, policy_verified: false,
      ...recorded, checklist_claims_verified: false,
      recorded_selected_document_statuses:ctx.evidence.map(e=>[e.source_id,e.document_status]).sort((a,b)=>a[0].localeCompare(b[0])) },
    authority_citations: ['IRC §6107(b)'],
  };
}

/** A50: Renewal Agent — prepares next-tax-year engagement rollover checklist & carryover tracking items. */
export function runA50Renewal(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !RENEWAL_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('RENEWAL_SCOPE_DENIED', 403);
  let plan: ReturnType<typeof renewalPlan>;
  try { plan = renewalPlan(payload, scope, caseRecord); }
  catch { throw new WorkforceError('RENEWAL_INVALID_INPUT', 400); }
  const { next, carryovers, docs, details } = plan;
  const blocked = details.blockers.length > 0;
  const summary = blocked ? 'Renewal needs review: ' + details.blockers.join(', ') :
    `TY ${next} draft requires staff review and client confirmation.`;
  return {
    status: blocked ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED', summary,
    findings: [{
      code: blocked ? 'RENEWAL_PREREQUISITES_MISSING' : 'RENEWAL_ROLLOVER_PREPARED',
      severity: blocked ? 'WARNING' : 'INFO', summary, evidence_source_ids: [],
      recommended_human_action: 'Verify catalog terms and obtain client confirmation before opening an engagement.',
    }],
    structured_data: { ...details, next_tax_year: next, carryover_items: carryovers,
      recurring_document_checklist: docs, renewal_engagement_created: false },
  };
}

const OPS_ROLES = ['operations', 'practice_manager', 'accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea', 'admin', 'super_admin'] as const;

export const BATCH_5_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A43', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Client Communication Agent', workflow_stages: [1, 2, 3, 4, 15, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'topic', 'requested_items', 'recipient_role', 'recipient_client_id'], authorized_tools: ['message.draft'],
    data_classes: ['INTERNAL'], output_audience: 'CLIENT_DRAFT_FOR_STAFF_APPROVAL', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA43ClientCommunication',
    handler: runA43ClientCommunication,
  },
  {
    agent_id: 'A44', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Appointment Agent', workflow_stages: [1, 2, 15, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'preferred_slots_iso', 'meeting_purpose', 'duration_minutes', 'free_windows', 'busy_windows', 'buffer_before_minutes', 'buffer_after_minutes'], authorized_tools: ['calendar.read'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA44Appointment',
    handler: runA44Appointment,
  },
  {
    agent_id: 'A45', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Task Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'task_title', 'due_date', 'assignee_role', 'workflow_event_id', 'task_kind'], authorized_tools: ['workflow.propose'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA45TaskProposal',
    handler: runA45TaskProposal,
  },
  {
    agent_id: 'A46', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Deadline Agent', workflow_stages: [1, 2, 3, 10, 15, 16, 17],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'entity_type', 'as_of_date', 'calendar', 'calendar_document_version'], authorized_tools: ['calendar.read', 'workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'PRACTICE_MANAGER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA46Deadline',
    handler: runA46Deadline,
  },
  {
    agent_id: 'A47', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Billing Agent', workflow_stages: [2, 15, 18],
    allowed_roles: BILLING_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION', 'APPROVE_PROPOSAL'],
    authorized_inputs: ['scope', 'line_items', 'approved_charges', 'invoice_status', 'engagement_limit_cents', 'previously_billed_cents', 'invoice_id'], authorized_tools: ['billing.read'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'OPERATIONS_STAFF', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA47Billing',
    handler: runA47Billing,
  },
  {
    agent_id: 'A48', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Payment Reconciliation Agent', workflow_stages: [15, 18],
    allowed_roles: ACCOUNTING_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['RETURN_FOR_CORRECTION', 'ESCALATE', 'ACKNOWLEDGE'],
    authorized_inputs: ['scope', 'invoice_total_cents', 'payments_received_cents', 'invoice_id', 'payments', 'invoice_currency'], authorized_tools: ['billing.read'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA48PaymentReconciliation',
    handler: runA48PaymentReconciliation,
  },
  {
    agent_id: 'A49', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Archive Agent', workflow_stages: [16, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['RETURN_FOR_CORRECTION', 'ACKNOWLEDGE'],
    authorized_inputs: ['scope', 'signed_engagement_letter', 'final_return_copy', 'signed_form_8879', 'workpaper_index_complete', 'audit_trail_sealed', 'workpapers_bundle', 'audit_log_export', 'retention_category', 'signed_return_pdf', 'form_8879', 'expected_final_return_pin'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'OPERATIONS_STAFF', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA49Archive',
    handler: runA49Archive,
  },
  {
    agent_id: 'A50', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Renewal Agent', workflow_stages: [17, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'DISMISS'],
    authorized_inputs: ['scope', 'carryover_items', 'prior_year_document_types', 'prior_service_codes', 'service_catalog'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA50Renewal',
    handler: runA50Renewal,
  },
]);
