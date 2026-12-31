import { RENEWAL_ROLES, renewalPlan } from '../renewalPlan';
import { ARCHIVE_ROLES, archiveChecklist } from '../archiveChecklist';
import { ACCOUNTING_ROLES, reconcilePayments } from '../paymentProposal';
import { billingDraft, BILLING_ROLES } from '../billingDraft';
import { deadlineDraft } from '../deadlineDraft';
import { taskProposal } from '../taskProposal';
import { appointmentOptions } from '../appointmentOptions';
import { clientDraft } from '../clientDraft';
/**
 * TaxGuard AI Workforce — Batch 5: Practice Operations (A43–A50)
 *
 * Strictly prepares operational drafts behind staff confirmation. Never sends
 * client messages, issues invoices, charges payments, or alters case status autonomously.
 */

import type { SpecializedAgentContext, SpecializedAgentOutput } from '../types';

export function runA43ClientCommunication(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const { topic, draftBody, items, template, checklist } = clientDraft(ctx.payload, ctx.taxYear);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Client communication draft prepared for "${topic}" (${items.length} requested item(s)). Held for staff approval; never auto-sent.`,
    findings: [{ code: 'A43_CLIENT_DRAFT_PREPARED', severity: 'LOW', message: 'Outbound client communication awaits staff review and manual dispatch.' }],
    authorityCitations: ['Destria Client Communications Governance Policy'],
    structuredResult: { topic, draftBody, template, recipientRole: 'client', recipientChecklist: checklist, autoSent: false },
  };
}

export function runA44Appointment(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const { slots, purpose, duration, excluded, next, before, after } = appointmentOptions(ctx.payload);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Prepared appointment proposal for "${purpose}" with ${slots.length} candidate slot(s); staff confirmation required (OV-05).`,
    findings: [{ code: 'A44_APPOINTMENT_PROPOSAL', severity: 'LOW', message: `Proposed slot: ${slots[0] || 'no match, request new preferences'}.` }],
    authorityCitations: ['TaxGuard Governance Policy OV-05 (Staff-Only AI Approval)'],
    structuredResult: { purpose, proposedSlot: slots[0] || null, slots, duration, excluded, next, bufferBeforeMinutes: before, bufferAfterMinutes: after, availabilityVerified: false, confirmed: false },
  };
}

export function runA45TaskProposal(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const { title, dueDate, assigneeRole, key, provenance } = taskProposal(ctx.payload, ctx);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'LOW',
    summary: `Workflow task proposal "${title}" (due ${dueDate ?? "unscheduled"}, role ${assigneeRole}) queued for staff approval.`,
    findings: [{ code: 'A45_TASK_PROPOSED', severity: 'LOW', message: `Task "${title}" not yet committed until approved by reviewer.` }],
    authorityCitations: ['TaxGuard Practice Task Governance'],
    structuredResult: { title, dueDate, assigneeRole, deduplicationKey: key, provenance, committed: false },
  };
}

export function runA46Deadline(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const { entityType, primary, details, first, urgency, extension } = deadlineDraft(ctx.payload, ctx.taxYear);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: urgency,
    summary: `Unverified ${entityType} draft. ${first.kind} ${first.due} is ${first.state} if outstanding.`,
    findings: [{ code: 'A46_DEADLINE_TRACKED', severity: urgency, message: details.assumption,
      metrics: { daysRemaining: first.days } }],
    authorityCitations: ['IRC §6072 Statutory Filing Dates'],
    structuredResult: { ...details, entityType, statutoryDate: primary, extension,
      daysRemaining: details.alerts.find(a => a.kind === 'FILING')!.days, urgency },
  };
}

export function runA47Billing(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!BILLING_ROLES.some(role => role === ctx.actorRole)) throw new Error('BILLING_SCOPE_DENIED');
  const { items, total: totalCents, referral, checks } = billingDraft(ctx.payload);
  const summary = referral ? 'Billing exceptions require correction: ' + checks.exceptions.join(', ')
    : `Draft total ${totalCents} cents. Staff must verify charges, terms and invoice status.`;
  const severity = referral ? 'HIGH' : 'MATERIAL';
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: referral ? 'A47_BILLING_EXCEPTION' : 'A47_BILLING_DRAFT', severity,
      message: summary, metrics: { totalCents, itemCount: items.length } }],
    authorityCitations: ['TaxGuard Governance Policy OV-10 (No Autonomous Billing/Payments)'],
    structuredResult: { ...checks, items, totalCents, exceptionReferral: referral, invoiceIssued: false, paymentCharged: false },
  };
}

export function runA48PaymentReconciliation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!ACCOUNTING_ROLES.some(role => role === ctx.actorRole)) throw new Error('PAYMENT_SCOPE_DENIED');
  const { invoiceTotal, received, balance, state, details } = reconcilePayments(ctx.payload, {
    tenant_id: ctx.tenantId, client_id: ctx.clientId, tax_case_id: ctx.taxCaseId, tax_year: ctx.taxYear,
  });
  const matched = state === 'PAID_IN_FULL';
  const severity = matched ? 'LOW' : 'MATERIAL';
  const summary = `Proposed balance ${balance} cents (${state}). Accounting must verify settlement.`;
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: matched ? 'A48_PAYMENT_MATCHED' : 'A48_PAYMENT_VARIANCE', severity,
      message: summary, metrics: { invoiceTotal, received, balance } }],
    authorityCitations: ['TaxGuard Accounts Receivable Reconciliation Standard'],
    structuredResult: { ...details, invoiceTotalCents: invoiceTotal, paymentsReceivedCents: received,
      balanceCents: balance, reconciliationState: state },
  };
}

export function runA49Archive(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!ARCHIVE_ROLES.some(role => role === ctx.actorRole)) throw new Error('ARCHIVE_SCOPE_DENIED');
  const { checks, missing, category } = archiveChecklist(ctx.payload);
  // This dispatcher has no authorized document collection.
  missing.push('verified_final_return');
  const summary = 'Archive evidence required: ' + missing.join(', ');
  return {
    status: 'REVIEW_REQUIRED', riskLevel: 'HIGH', summary,
    findings: [{ code: 'A49_ARCHIVE_MISSING_ARTIFACTS', severity: 'HIGH', message: summary }],
    authorityCitations: ['IRC §6107(b) Return Preparer Retention Requirement'],
    structuredResult: { readyForArchive: false, missingArtifacts: missing, checks,
      retentionCategory: category, policyVerified: false, caseArchived: false },
  };
}

export function runA50Renewal(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!RENEWAL_ROLES.some(role => role === ctx.actorRole)) throw new Error('RENEWAL_SCOPE_DENIED');
  const { next, carryovers, docs, details } = renewalPlan(ctx.payload, {
    tenant_id: ctx.tenantId, client_id: ctx.clientId, tax_case_id: ctx.taxCaseId, tax_year: ctx.taxYear,
  });
  const summary = 'Renewal needs review: ' + details.blockers.join(', ');
  return {
    status: 'REVIEW_REQUIRED', riskLevel: 'LOW', summary,
    findings: [{ code: 'A50_RENEWAL_PREREQUISITES', severity: 'LOW', message: summary }],
    authorityCitations: ['TaxGuard Stage 17–18 Renewal & Carry-Forward Standard'],
    structuredResult: { ...details, nextTaxYear: next, carryovers, expectedPriorDocs: docs, engagementCreated: false },
  };
}
