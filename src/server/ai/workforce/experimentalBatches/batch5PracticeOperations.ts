/**
 * TaxGuard AI Workforce — Batch 5: Practice Operations (A43–A50)
 *
 * Strictly prepares operational drafts behind staff confirmation. Never sends
 * client messages, issues invoices, charges payments, or alters case status autonomously.
 */

import type { SpecializedAgentContext, SpecializedAgentOutput } from '../types';

export function runA43ClientCommunication(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const topic = String(ctx.payload.topic || 'Outstanding Tax Documents');
  const items: string[] = Array.isArray(ctx.payload.requested_items) ? ctx.payload.requested_items.map(String) : [];
  const draftBody = `Hello,\n\nRegarding ${topic} for your ${ctx.taxYear} engagement, please upload the following items through your secure Destria Tax Services Client Portal:\n${items.map((i) => `- ${i}`).join('\n') || '- Supporting tax documentation'}\n\nThank you,\nDestria Tax Services LLC`;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Client communication draft prepared for "${topic}" (${items.length} requested item(s)). Held for staff approval; never auto-sent.`,
    findings: [{ code: 'A43_CLIENT_DRAFT_PREPARED', severity: 'LOW', message: 'Outbound client communication awaits staff review and manual dispatch.' }],
    authorityCitations: ['Destria Client Communications Governance Policy'],
    structuredResult: { topic, draftBody, autoSent: false },
  };
}

export function runA44Appointment(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const slots: string[] = Array.isArray(ctx.payload.preferred_slots_iso) ? ctx.payload.preferred_slots_iso.map(String) : [];
  const purpose = String(ctx.payload.meeting_purpose || 'Tax Return Review');
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Prepared appointment proposal for "${purpose}" with ${slots.length} candidate slot(s); staff confirmation required (OV-05).`,
    findings: [{ code: 'A44_APPOINTMENT_PROPOSAL', severity: 'LOW', message: `Proposed slot: ${slots[0] || 'TBD by staff'}.` }],
    authorityCitations: ['TaxGuard Governance Policy OV-05 (Staff-Only AI Approval)'],
    structuredResult: { purpose, proposedSlot: slots[0] || null, confirmed: false },
  };
}

export function runA45TaskProposal(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const title = String(ctx.payload.task_title || 'Follow up on missing workpapers');
  const dueDate = String(ctx.payload.due_date || `${ctx.taxYear + 1}-04-01`);
  const assigneeRole = String(ctx.payload.assignee_role || 'preparer');
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Workflow task proposal "${title}" (due ${dueDate}, role ${assigneeRole}) queued for staff approval.`,
    findings: [{ code: 'A45_TASK_PROPOSED', severity: 'LOW', message: `Task "${title}" not yet committed until approved by reviewer.` }],
    authorityCitations: ['TaxGuard Practice Task Governance'],
    structuredResult: { title, dueDate, assigneeRole, committed: false },
  };
}

export function runA46Deadline(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const entityType = String(ctx.payload.entity_type || '1040').toUpperCase();
  const asOf = Date.parse(String(ctx.payload.as_of_date || new Date().toISOString().slice(0, 10))) || Date.now();
  const filingYear = ctx.taxYear + 1;
  const statutoryDate = entityType === '1065' || entityType === '1120S' ? `${filingYear}-03-15` : `${filingYear}-04-15`;
  const daysRemaining = Math.ceil((Date.parse(statutoryDate) - asOf) / 86_400_000);
  const urgency = daysRemaining <= 7 ? 'CRITICAL' : daysRemaining <= 21 ? 'HIGH' : 'LOW';

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: urgency,
    summary: `Statutory deadline for ${entityType} (TY ${ctx.taxYear}): ${statutoryDate} (${daysRemaining} day(s) remaining).`,
    findings: [{ code: 'A46_DEADLINE_TRACKED', severity: urgency, message: `${entityType} statutory filing/extension date ${statutoryDate} (${daysRemaining} days).`, metrics: { daysRemaining } }],
    authorityCitations: ['IRC §6072 Statutory Filing Dates'],
    structuredResult: { entityType, statutoryDate, daysRemaining, urgency },
  };
}

export function runA47Billing(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const items: Array<{ description: string; amount_cents: number }> = Array.isArray(ctx.payload.line_items) ? ctx.payload.line_items : [];
  const totalCents = items.reduce((s, i) => s + Math.max(0, Math.trunc(Number(i.amount_cents || 0))), 0);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Draft fee summary prepared (${items.length} line item(s), total ${totalCents}¢). No invoice issued and no payment charged (OV-10).`,
    findings: [{ code: 'A47_BILLING_DRAFT', severity: 'MATERIAL', message: `Draft total ${totalCents}¢ requires staff billing authorization.`, metrics: { totalCents, itemCount: items.length } }],
    authorityCitations: ['TaxGuard Governance Policy OV-10 (No Autonomous Billing/Payments)'],
    structuredResult: { totalCents, invoiceIssued: false, paymentCharged: false },
  };
}

export function runA48PaymentReconciliation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const invoiceTotal = Math.trunc(Number(ctx.payload.invoice_total_cents ?? 0));
  const received = Math.trunc(Number(ctx.payload.payments_received_cents ?? 0));
  const balance = invoiceTotal - received;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: balance !== 0 ? 'MATERIAL' : 'LOW',
    summary: balance === 0 ? `Invoice (${invoiceTotal}¢) matched in full.` : `Remaining unpaid/overpaid balance of ${balance}¢ requires accounting reconciliation.`,
    findings: [{ code: balance === 0 ? 'A48_PAYMENT_MATCHED' : 'A48_PAYMENT_VARIANCE', severity: balance === 0 ? 'LOW' : 'MATERIAL', message: `Invoiced ${invoiceTotal}¢ vs Received ${received}¢ (balance ${balance}¢).`, metrics: { invoiceTotal, received, balance } }],
    authorityCitations: ['TaxGuard Accounts Receivable Reconciliation Standard'],
    structuredResult: { invoiceTotalCents: invoiceTotal, paymentsReceivedCents: received, balanceCents: balance },
  };
}

export function runA49Archive(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const required = ['signed_return_pdf', 'form_8879', 'workpapers_bundle', 'audit_log_export'];
  const missing = required.filter((k) => !ctx.payload[k]);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: missing.length > 0 ? 'HIGH' : 'LOW',
    summary: `Retention archive check (7-year policy): ${missing.length === 0 ? 'Complete and ready for human archive lock' : `Missing ${missing.join(', ')}`}.`,
    findings: [{ code: missing.length === 0 ? 'A49_ARCHIVE_COMPLETE' : 'A49_ARCHIVE_MISSING_ARTIFACTS', severity: missing.length === 0 ? 'LOW' : 'HIGH', message: missing.length === 0 ? 'All required archival artifacts present.' : `Missing: ${missing.join(', ')}.` }],
    authorityCitations: ['IRC §6107(b) Return Preparer Retention Requirement'],
    structuredResult: { readyForArchive: missing.length === 0, missingArtifacts: missing },
  };
}

export function runA50Renewal(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const carryovers: string[] = Array.isArray(ctx.payload.carryover_items) ? ctx.payload.carryover_items.map(String) : [];
  const priorDocs: string[] = Array.isArray(ctx.payload.prior_year_document_types) ? ctx.payload.prior_year_document_types.map(String) : [];
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Prepared TY ${ctx.taxYear + 1} rollover package with ${carryovers.length} carryover item(s) and ${priorDocs.length} prior-year document expectations.`,
    findings: [{ code: 'A50_RENEWAL_ROLLOVER_PREPARED', severity: 'LOW', message: `Carryovers: ${carryovers.join(', ') || 'none'}.` }],
    authorityCitations: ['TaxGuard Stage 17–18 Renewal & Carry-Forward Standard'],
    structuredResult: { nextTaxYear: ctx.taxYear + 1, carryovers, expectedPriorDocs: priorDocs },
  };
}
