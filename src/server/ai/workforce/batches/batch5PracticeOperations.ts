import type { Json } from '../../../../ai/types';
import { sha256Json } from '../authority';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch5PracticeOperations.ts';

function intOr(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
}

/** A43: Client Communication Agent — drafts structured client outreach; NEVER sends external messages. */
export function runA43ClientCommunication(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const topic = typeof payload.topic === 'string' ? payload.topic.trim() : '';
  if (!topic) throw new WorkforceError('COMMUNICATION_TOPIC_REQUIRED', 400);

  if (topic.length > 160 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(topic)) {
    throw new WorkforceError('COMMUNICATION_TOPIC_INVALID', 400);
  }
  const requestedItems = payload.requested_items;
  if (requestedItems !== undefined && (!Array.isArray(requestedItems) || requestedItems.length > 25 ||
      requestedItems.some(item => typeof item !== 'string' || !item.trim() || item.trim().length > 160 ||
        /[\p{Cc}\p{Zl}\p{Zp}]/u.test(item)))) {
    throw new WorkforceError('COMMUNICATION_REQUESTED_ITEMS_INVALID', 400);
  }
  const items = strArray(requestedItems).map(item => item.trim());
  const subject = `TaxGuard Case Update (${ctx.scope.tax_year}) — ${topic}`;
  const draftBody = [
    `Subject: ${subject}`,
    '',
    'Hello,',
    items.length
      ? `To continue preparing your ${ctx.scope.tax_year} engagement, please upload the following item(s) through the secure Client Portal: ${items.join(', ')}.`
      : `We are writing with an update regarding your ${ctx.scope.tax_year} engagement (${topic}).`,
    'Please do not send sensitive tax documents by regular email.',
  ].join('\n');

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Drafted client communication for "${topic}". Outbound transmission is blocked pending staff authorization.`,
    findings: [
      {
        code: 'CLIENT_MESSAGE_DRAFT_CREATED',
        severity: 'INFO',
        summary: 'Draft message ready for staff review; external messaging remains strictly human-authorized.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Staff must review, edit if necessary, and send via the authorized Communications module.',
      },
    ],
    structured_data: {
      topic,
      draft_subject: subject,
      draft_message: draftBody,
      recipient_confirmation_checklist: [
        'Confirm the intended recipient is authorized for this case.',
        'Verify the recipient address against the approved case contact record.',
        'Review the draft for sensitive information before sending.',
      ],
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
  const requestedSlots = payload.preferred_slots_iso;
  if (requestedSlots === undefined || (Array.isArray(requestedSlots) && requestedSlots.length === 0)) {
    throw new WorkforceError('APPOINTMENT_SLOTS_REQUIRED', 400);
  }
  if (!Array.isArray(requestedSlots) || requestedSlots.length > 50) {
    throw new WorkforceError('APPOINTMENT_SLOTS_INVALID', 400);
  }
  const slotTimes = new Set<number>();
  for (const slot of requestedSlots) {
    const match = typeof slot === 'string'
      ? /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(slot)
      : null;
    if (!match || match[0] !== slot) throw new WorkforceError('APPOINTMENT_SLOTS_INVALID', 400);
    const date = new Date(`${match[1]}T00:00:00Z`);
    const timestamp = Date.parse(slot);
    if (!Number.isFinite(timestamp) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]) {
      throw new WorkforceError('APPOINTMENT_SLOTS_INVALID', 400);
    }
    slotTimes.add(timestamp);
  }
  const preferredSlots = [...slotTimes].sort((a, b) => a - b).map(timestamp => new Date(timestamp).toISOString());
  const purpose = payload.meeting_purpose === undefined
    ? 'Tax Review Consultation'
    : typeof payload.meeting_purpose === 'string' ? payload.meeting_purpose.trim() : '';
  if (!purpose || purpose.length > 160 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(purpose)) {
    throw new WorkforceError('APPOINTMENT_PURPOSE_INVALID', 400);
  }

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Proposed ${preferredSlots.length} appointment option(s) for "${purpose}". Per OV-05, staff confirmation is required.`,
    findings: [
      {
        code: 'APPOINTMENT_PROPOSAL_CREATED',
        severity: 'INFO',
        summary: `Candidate slots: ${preferredSlots.join(', ')}. Calendar booking requires staff authorization (OV-05).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['TaxGuard OV-05 (Staff Review Required; Client Cannot Approve AI Work)'],
        recommended_human_action: 'Staff confirms calendar availability and books appointment via Scheduling.',
      },
    ],
    structured_data: {
      meeting_purpose: purpose,
      candidate_slots: preferredSlots,
      calendar_booked: false,
    },
    authority_citations: ['TaxGuard OV-05'],
  };
}

/** A45: Task Agent — proposes policy-controlled workflow tasks without mutating task store autonomously. */
export function runA45TaskProposal(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const title = typeof payload.task_title === 'string' ? payload.task_title.trim() : '';
  const dueDate = payload.due_date ?? null;
  const assigneeRole = payload.assignee_role === undefined ? 'accountant' : payload.assignee_role;
  if (title.length < 3) throw new WorkforceError('TASK_TITLE_REQUIRED', 400);
  if (title.length > 160 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) throw new WorkforceError('TASK_TITLE_INVALID', 400);
  if (dueDate !== null) {
    if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      throw new WorkforceError('TASK_DUE_DATE_INVALID', 400);
    }
    const timestamp = Date.parse(dueDate);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== dueDate) {
      throw new WorkforceError('TASK_DUE_DATE_INVALID', 400);
    }
  }
  if (typeof assigneeRole !== 'string' || !OPS_ROLES.some(role => role === assigneeRole)) {
    throw new WorkforceError('TASK_ASSIGNEE_ROLE_INVALID', 400);
  }
  const proposalKey = sha256Json({
    agent_id: 'A45',
    scope: ctx.scope,
    workflow_stage: ctx.workflow_stage,
    title: title.replace(/\s+/g, ' ').toLowerCase(),
    assignee_role: assigneeRole,
    due_date: dueDate,
  });

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Proposed workflow task "${title}" for role ${assigneeRole}. Policy-controlled human confirmation required.`,
    findings: [
      {
        code: 'WORKFLOW_TASK_PROPOSED',
        severity: 'INFO',
        summary: `Draft task "${title}" (due ${dueDate ?? 'unscheduled'}) queued for staff confirmation.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Staff/manager approves and creates task in Practice Operations.',
      },
    ],
    structured_data: {
      task_title: title,
      assignee_role: assigneeRole,
      due_date: typeof dueDate === 'string' ? dueDate : null,
      proposal_deduplication_key: proposalKey,
      task_persisted_authoritatively: false,
    },
  };
}

/** A46: Deadline Agent — flags upcoming and overdue dates for staff verification. */
export function runA46Deadline(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const entityType = typeof payload.entity_type === 'string' ? payload.entity_type.trim().toUpperCase() : null;
  const parseDate = (value: unknown): string | null => {
    if (value === undefined) return null;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const timestamp = Date.parse(value);
      if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value) return value;
    }
    throw new WorkforceError('DEADLINE_DATE_INVALID', 400);
  };
  const primaryDeadline = parseDate(payload.primary_deadline);
  const extensionDeadline = parseDate(payload.extension_deadline);
  const referenceDate = parseDate(payload.as_of_date) ?? new Date().toISOString().slice(0, 10);
  if (primaryDeadline && extensionDeadline && extensionDeadline < primaryDeadline) {
    throw new WorkforceError('DEADLINE_EXTENSION_PRECEDES_PRIMARY', 400);
  }

  const daysRemaining = primaryDeadline
    ? (Date.parse(primaryDeadline) - Date.parse(referenceDate)) / 86_400_000
    : null;
  const urgent = daysRemaining !== null && daysRemaining <= 14;
  const summary = daysRemaining === null
    ? 'Supply the applicable filing deadline from the case calendar.'
    : daysRemaining < 0
      ? `The supplied filing deadline ${primaryDeadline} is ${-daysRemaining} day(s) overdue.`
      : `The supplied filing deadline ${primaryDeadline} is in ${daysRemaining} day(s).`;

  return {
    status: daysRemaining === null ? 'EVIDENCE_REQUIRED' : urgent ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: daysRemaining === null ? 'DEADLINE_SOURCE_REQUIRED' : urgent ? 'DEADLINE_ESCALATION_WINDOW' : 'DEADLINE_TRACKED_ADVISORY',
        severity: urgent ? 'HIGH' : daysRemaining === null ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Staff verifies jurisdiction, the applicable due date, and extension status against the case calendar and supporting records.',
      },
    ],
    structured_data: {
      entity_type: entityType,
      primary_deadline: primaryDeadline,
      extension_deadline: extensionDeadline,
      as_of_date: referenceDate,
      days_remaining: daysRemaining,
      escalation_triggered: urgent,
    },
  };
}

/** A47: Billing Agent — computes invoice fee summary in integer cents; NEVER issues invoices or charges payments (OV-10). */
export function runA47Billing(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const lineItems = Array.isArray(payload.line_items) ? payload.line_items : [];
  if (lineItems.length === 0) throw new WorkforceError('BILLING_LINE_ITEMS_REQUIRED', 400);

  let subtotalCents = 0;
  const normalized: Json[] = [];
  for (const item of lineItems) {
    if (!item || typeof item !== 'object') throw new WorkforceError('BILLING_INVALID_LINE_ITEM', 400);
    const rec = item as Record<string, unknown>;
    const desc = typeof rec.description === 'string' && rec.description.trim() ? rec.description.trim() : null;
    const amountCents = intOr(rec.amount_cents, -1);
    if (!desc || amountCents < 0) throw new WorkforceError('BILLING_INVALID_LINE_ITEM', 400);
    subtotalCents += amountCents;
    if (!Number.isSafeInteger(subtotalCents)) throw new WorkforceError('BILLING_SUBTOTAL_OUT_OF_RANGE', 400);
    normalized.push({ description: desc, amount_cents: amountCents });
  }

  const expectedSubtotal = payload.expected_subtotal_cents === undefined ? null : intOr(payload.expected_subtotal_cents, -1);
  if (expectedSubtotal !== null && expectedSubtotal < 0) {
    throw new WorkforceError('BILLING_EXPECTED_SUBTOTAL_INVALID', 400);
  }
  const variance = expectedSubtotal === null ? null : subtotalCents - expectedSubtotal;
  const discrepancy = variance !== null && variance !== 0;

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Drafted billing summary of ${subtotalCents} cents across ${normalized.length} line item(s). Invoice issuance and payment collection remain blocked behind authorized staff approval.`,
    findings: [
      {
        code: discrepancy ? 'INVOICE_DRAFT_SUBTOTAL_DISCREPANCY' : 'INVOICE_DRAFT_PREPARED',
        severity: discrepancy ? 'WARNING' : 'INFO',
        summary: discrepancy
          ? `Draft subtotal differs from the supplied expected subtotal by ${variance} cents.`
          : `Draft invoice total ${subtotalCents} cents prepared; no charge or external payment triggered (OV-10).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['TaxGuard OV-10 (Live Payments Disabled)'],
        recommended_human_action: 'Authorized billing staff reviews engagement fee terms before issuing invoice.',
      },
    ],
    structured_data: {
      line_items: normalized,
      subtotal_cents: subtotalCents,
      expected_subtotal_cents: expectedSubtotal,
      subtotal_variance_cents: variance,
      invoice_issued: false,
      payment_charged: false,
    },
    authority_citations: ['TaxGuard OV-10'],
  };
}

/** A48: Payment Reconciliation Agent — matches recorded payment receipts to invoice balances in integer cents. */
export function runA48PaymentReconciliation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const invoiceTotal = intOr(payload.invoice_total_cents, -1);
  const paymentsReceived = intOr(payload.payments_received_cents, -1);
  if (invoiceTotal < 0 || paymentsReceived < 0) throw new WorkforceError('PAYMENT_RECON_INVALID_AMOUNTS', 400);
  const balance = invoiceTotal - paymentsReceived;
  const hasEvidence = ctx.evidence.length > 0;
  const state = !hasEvidence ? 'SUPPORTING_RECORDS_REQUIRED' : balance === 0 ? 'PAID_IN_FULL' : balance > 0 ? 'BALANCE_OPEN' : 'OVERPAYMENT_CREDIT_REVIEW';

  return {
    status: hasEvidence ? 'REVIEW_REQUIRED' : 'EVIDENCE_REQUIRED',
    summary: `Provisional reconciliation (${state}): invoice ${invoiceTotal} cents vs. payments ${paymentsReceived} cents (difference ${balance} cents).`,
    findings: [
      {
        code: `PAYMENT_STATUS_${state}`,
        severity: balance < 0 ? 'HIGH' : hasEvidence ? 'INFO' : 'WARNING',
        summary: `Invoice balance ${balance} cents (${state}). Accounting verifies invoice linkage and receipt settlement before posting.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Accounting staff verifies receipt settlement and posts reconciliation.',
      },
    ],
    structured_data: {
      invoice_total_cents: invoiceTotal,
      payments_received_cents: paymentsReceived,
      remaining_balance_cents: balance,
      reconciliation_state: state,
      settlement_verified: false,
      refund_or_adjustment_posted: false,
    },
  };
}

/** A49: Archive Agent — checks statutory retention package completeness before case archival. */
export function runA49Archive(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const required = {
    signed_engagement_letter: payload.signed_engagement_letter === true,
    final_return_copy: payload.final_return_copy === true,
    signed_form_8879: payload.signed_form_8879 === true,
    workpaper_index_complete: payload.workpaper_index_complete === true,
    audit_trail_sealed: payload.audit_trail_sealed === true,
    supporting_records_attached: ctx.evidence.length > 0,
  };
  const missing = Object.entries(required).filter(([, ok]) => !ok).map(([k]) => k);

  return {
    status: missing.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: missing.length
      ? `Archival completeness blocked: missing ${missing.join(', ')}.`
      : 'Archive checklist and case evidence are ready for staff verification.',
    findings: [
      {
        code: missing.length ? 'ARCHIVE_PACKAGE_INCOMPLETE' : 'ARCHIVE_PACKAGE_REVIEW_REQUIRED',
        severity: missing.length ? 'WARNING' : 'INFO',
        summary: missing.length ? `Missing retention artifacts: ${missing.join(', ')}.` : 'Verify each checklist item against the attached case records before locking the archive.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['IRC §6107(b) (Preparer Record Retention)'],
        recommended_human_action: 'Staff confirms retention lock; archival never deletes source audit records.',
      },
    ],
    structured_data: { checks: required, missing_artifacts: missing, case_archived: false },
    authority_citations: ['IRC §6107(b)'],
  };
}

/** A50: Renewal Agent — prepares next-tax-year engagement rollover checklist & carryover tracking items. */
export function runA50Renewal(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const nextYear = ctx.scope.tax_year + 1;
  const readChecklist = (field: 'carryover_items' | 'prior_year_document_types'): string[] | null => {
    const entries = payload[field];
    if (entries === undefined) return null;
    if (!Array.isArray(entries) || entries.length > 50 || entries.some(entry =>
      typeof entry !== 'string' || !entry.trim() || entry.trim().length > 160 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(entry))) {
      throw new WorkforceError('RENEWAL_CHECKLIST_INVALID', 400, { field });
    }
    return [...new Set(entries.map(entry => entry.trim()))];
  };
  const carryovers = readChecklist('carryover_items');
  const recurringDocs = readChecklist('prior_year_document_types');
  const missingInputs = [
    ...(carryovers === null ? ['carryover_items'] : []),
    ...(recurringDocs === null ? ['prior_year_document_types'] : []),
  ];

  return {
    status: missingInputs.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: missingInputs.length
      ? `Confirm ${missingInputs.join(', ')} before reviewing the TY ${nextYear} renewal checklist.`
      : `Prepared TY ${nextYear} renewal checklist for staff review.`,
    findings: [
      {
        code: missingInputs.length ? 'RENEWAL_CHECKLIST_INPUTS_REQUIRED' : 'RENEWAL_ROLLOVER_PREPARED',
        severity: missingInputs.length ? 'WARNING' : 'INFO',
        summary: 'Staff verifies the prior engagement, confirmed carryovers, and next-year service needs.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Staff reviews the checklist before initiating the next-year engagement letter.',
      },
    ],
    structured_data: {
      next_tax_year: nextYear,
      carryover_items: carryovers ?? [],
      missing_checklist_inputs: missingInputs,
      recurring_document_checklist: recurringDocs ?? [],
      renewal_engagement_created: false,
    },
  };
}

const OPS_ROLES = ['operations', 'practice_manager', 'accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea', 'admin', 'super_admin'] as const;

export const BATCH_5_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A43', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Client Communication Agent', workflow_stages: [1, 2, 3, 4, 15, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'topic', 'requested_items'], authorized_tools: ['message.draft'],
    data_classes: ['INTERNAL'], output_audience: 'CLIENT_DRAFT_FOR_STAFF_APPROVAL', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA43ClientCommunication',
    handler: runA43ClientCommunication,
  },
  {
    agent_id: 'A44', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Appointment Agent', workflow_stages: [1, 2, 15, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'preferred_slots_iso', 'meeting_purpose'], authorized_tools: ['calendar.read'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA44Appointment',
    handler: runA44Appointment,
  },
  {
    agent_id: 'A45', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Task Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'task_title', 'due_date', 'assignee_role'], authorized_tools: ['workflow.propose'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA45TaskProposal',
    handler: runA45TaskProposal,
  },
  {
    agent_id: 'A46', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Deadline Agent', workflow_stages: [1, 2, 3, 10, 15, 16, 17],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'entity_type', 'as_of_date', 'primary_deadline', 'extension_deadline'], authorized_tools: ['calendar.read', 'workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'PRACTICE_MANAGER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA46Deadline',
    handler: runA46Deadline,
  },
  {
    agent_id: 'A47', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Billing Agent', workflow_stages: [2, 15, 18],
    allowed_roles: ['operations', 'practice_manager', 'accountant', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'line_items', 'expected_subtotal_cents'], authorized_tools: ['billing.read'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'OPERATIONS_STAFF', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA47Billing',
    handler: runA47Billing,
  },
  {
    agent_id: 'A48', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Payment Reconciliation Agent', workflow_stages: [15, 18],
    allowed_roles: ['accountant', 'bookkeeper', 'practice_manager', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'invoice_total_cents', 'payments_received_cents'], authorized_tools: ['billing.read'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA48PaymentReconciliation',
    handler: runA48PaymentReconciliation,
  },
  {
    agent_id: 'A49', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Archive Agent', workflow_stages: [18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'signed_engagement_letter', 'final_return_copy', 'signed_form_8879', 'workpaper_index_complete', 'audit_trail_sealed'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL'],
    output_audience: 'OPERATIONS_STAFF', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA49Archive',
    handler: runA49Archive,
  },
  {
    agent_id: 'A50', batch_id: 'BATCH_5_PRACTICE_OPERATIONS', category: 'PRACTICE_OPERATIONS',
    overview_name: 'Renewal Agent', workflow_stages: [18],
    allowed_roles: OPS_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'DISMISS'],
    authorized_inputs: ['scope', 'carryover_items', 'prior_year_document_types'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'LOW',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA50Renewal',
    handler: runA50Renewal,
  },
]);
