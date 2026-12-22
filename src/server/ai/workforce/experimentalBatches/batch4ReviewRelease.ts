import { assessMateriality } from '../materiality';
import { draftExceptions } from '../exceptionDrafts';
/**
 * TaxGuard AI Workforce — Batch 4: Review, QC, Release & Post-Filing (A32–A42)
 *
 * Preserves A39 strictly as RESERVED and FAIL-CLOSED (503 AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION).
 * Never signs, files, or auto-approves any tax return.
 */

import crypto from 'crypto';
import type { SpecializedAgentContext, SpecializedAgentFinding, SpecializedAgentOutput } from '../types';

export function runA32Exception(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const exceptions = draftExceptions(ctx.payload.exceptions).map(({ source_id, ...draft }) => ({
    ...draft, evidence_requested: !!source_id, evidence_verified: false,
  }));
  const criticalCount = exceptions.filter((e) => String(e.severity || '').toUpperCase() === 'CRITICAL').length;
  const highCount = exceptions.filter((e) => String(e.severity || '').toUpperCase() === 'HIGH').length;
  const routeTo = criticalCount > 0 ? 'CPA_EA_SENIOR_REVIEWER' : highCount > 0 ? 'REVIEWER' : 'PREPARER';

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: criticalCount > 0 ? 'CRITICAL' : highCount > 0 ? 'HIGH' : 'LOW',
    summary: `Classified ${exceptions.length} exception(s) (${criticalCount} critical, ${highCount} high) with proposed escalation to ${routeTo}.`,
    findings: [{ code: 'A32_EXCEPTION_ROUTING', severity: criticalCount > 0 ? 'CRITICAL' : 'MATERIAL', message: `Proposed batch review for ${exceptions.length} exception(s) by ${routeTo}.`, metrics: { total: exceptions.length, criticalCount, highCount } }],
    authorityCitations: ['TaxGuard Exception Management & Escalation Policy'],
    structuredResult: { drafts: exceptions, assignmentWritten: false, routeTo, criticalCount, highCount, total: exceptions.length },
  };
}

export function runA33RiskMateriality(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const result = assessMateriality(ctx.payload);
  if (!result.complete || result.relative === null || !result.relativeTier || result.bps === null) {
    return {
      status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED', riskLevel: 'HIGH',
      summary: 'Relative materiality unavailable. CPA/EA review required.',
      findings: [{ code: 'A33_RATIO_UNAVAILABLE', severity: 'HIGH', message: 'Confirm income and risk signals.' }],
      authorityCitations: ['TaxGuard OV-09'],
      structuredResult: { autoApproved: false, ...(result.complete ? { rationale: result.rationale } : { missing: result.missing }) },
    };
  }
  const { relative: score, relativeTier: riskLevel, bps: materialityBps, count: openExceptions } = result;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel,
    summary: `Risk & materiality score ${score}/100 (${riskLevel}; disputed ratio ${(materialityBps / 100).toFixed(2)}%). Auto-approval is permanently disabled (OV-09).`,
    findings: [{ code: 'A33_RISK_MATERIALITY_SCORED', severity: riskLevel, message: `Score ${score}/100; human CPA/EA review mandatory regardless of score.`, metrics: { score, materialityBps, openExceptions } }],
    authorityCitations: ['TaxGuard Governance Policy OV-09 (Zero Auto-Approval)', 'IRC §6662 Accuracy-Related Penalties'],
    structuredResult: { rationale: result.rationale, score, materialityBps, autoApproved: false },
  };
}

export function runA34ReviewerSupport(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const questions: string[] = Array.isArray(ctx.payload.review_questions) ? ctx.payload.review_questions.map(String) : [];
  const workpapersComplete = ctx.payload.workpapers_complete !== false;
  const unresolvedDiagnostics = Math.max(0, Math.trunc(Number(ctx.payload.unresolved_diagnostics ?? 0)));
  const findings: SpecializedAgentFinding[] = [];
  if (!workpapersComplete) findings.push({ code: 'A34_WORKPAPERS_INCOMPLETE', severity: 'HIGH', message: 'Supporting workpapers are incomplete for second-level review.' });
  if (unresolvedDiagnostics > 0) findings.push({ code: 'A34_UNRESOLVED_DIAGNOSTICS', severity: 'HIGH', message: `${unresolvedDiagnostics} unresolved diagnostic(s) remain.` });
  if (findings.length === 0) findings.push({ code: 'A34_REVIEW_PACKAGE_READY', severity: 'LOW', message: `Compiled ${questions.length} reviewer checklist question(s).` });

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: findings.some((f) => f.severity === 'HIGH') ? 'HIGH' : 'LOW',
    summary: `Second-level review dossier evaluated (${questions.length} open question(s), ${unresolvedDiagnostics} unresolved diagnostic(s)).`,
    findings,
    authorityCitations: ['AICPA Statements on Standards for Tax Services (SSTS)'],
    structuredResult: { questionCount: questions.length, workpapersComplete, unresolvedDiagnostics },
  };
}

export function runA35QualityControl(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const blockers: string[] = [];
  if (!ctx.payload.second_level_review_signed) blockers.push('Second-level review not signed');
  if (Number(ctx.payload.critical_diagnostics ?? 0) > 0) blockers.push('Critical diagnostics open');
  if (ctx.payload.reconciliations_tied === false) blockers.push('Reconciliations not tied');
  if (ctx.payload.citations_verified === false) blockers.push('Authority citations unverified');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: blockers.length > 0 ? 'CRITICAL' : 'LOW',
    summary: `Final QC gate verification: ${blockers.length === 0 ? 'PASSED advisory check (CPA/EA sign-off required)' : `${blockers.length} blocker(s)`}.`,
    findings: [{ code: blockers.length === 0 ? 'A35_QC_PASSED_ADVISORY' : 'A35_QC_BLOCKED', severity: blockers.length === 0 ? 'LOW' : 'CRITICAL', message: blockers.join('; ') || 'All final QC checks passed.' }],
    authorityCitations: ['Circular 230 §10.36 Procedures to Ensure Compliance'],
    structuredResult: { qcReady: blockers.length === 0, blockers },
  };
}

export function runA36SignatureReadiness(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const blockers: string[] = [];
  if (!ctx.payload.qc_approved) blockers.push('Independent QC not approved');
  if (!ctx.payload.identity_verified) blockers.push('Taxpayer identity not verified');
  if (Number(ctx.payload.open_exceptions ?? 0) > 0) blockers.push('Open exceptions remain');
  if (!ctx.payload.final_return_locked) blockers.push('Final return version not locked');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: blockers.length > 0 ? 'HIGH' : 'LOW',
    summary: `Form 8879/8878 signature readiness: ${blockers.length === 0 ? 'READY for human signature request' : `${blockers.length} prerequisite(s) missing`}. AI never signs returns.`,
    findings: [{ code: blockers.length === 0 ? 'A36_SIGNATURE_READY' : 'A36_SIGNATURE_BLOCKED', severity: blockers.length === 0 ? 'LOW' : 'HIGH', message: blockers.join('; ') || 'All Form 8879/8878 prerequisites met.' }],
    authorityCitations: ['IRS Form 8879 E-File Signature Authorization'],
    structuredResult: { signatureReady: blockers.length === 0, blockers, signedByAi: false },
  };
}

export function runA37FilingReadiness(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const blockers: string[] = [];
  if (!ctx.payload.form_8879_signed) blockers.push('Signed Form 8879 not on file');
  if (!ctx.payload.cpa_release_recorded) blockers.push('CPA/EA final release not recorded');
  if (Number(ctx.payload.blocking_diagnostics ?? 0) > 0) blockers.push('Blocking diagnostics present');
  if (!ctx.payload.filing_authorization_confirmed) blockers.push('Explicit human filing authorization missing');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: blockers.length > 0 ? 'CRITICAL' : 'MATERIAL',
    summary: `Pre-filing gate verification: ${blockers.length === 0 ? 'All human prerequisites confirmed (live transmission remains disabled OV-10)' : `${blockers.length} blocker(s)`}.`,
    findings: [{ code: blockers.length === 0 ? 'A37_FILING_GATES_SATISFIED' : 'A37_FILING_BLOCKED', severity: blockers.length === 0 ? 'MATERIAL' : 'CRITICAL', message: blockers.join('; ') || 'All pre-filing checks satisfied.' }],
    authorityCitations: ['IRS Publication 1345 Authorized IRS e-file Providers', 'Policy OV-10'],
    structuredResult: { readyForAuthorizedFiler: blockers.length === 0, blockers, liveTransmissionEnabled: false },
  };
}

export function runA38FilingManifest(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const forms: string[] = Array.isArray(ctx.payload.included_forms) ? ctx.payload.included_forms.map(String) : ['Form 1040'];
  const checksum = crypto.createHash('sha256').update(JSON.stringify({ caseId: ctx.taxCaseId, taxYear: ctx.taxYear, forms })).digest('hex');
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Advisory filing manifest built for ${forms.length} form(s) (SHA-256 ${checksum.slice(0, 16)}...). Live e-file transmission permanently disabled (OV-10).`,
    findings: [{ code: 'A38_MANIFEST_CHECKSUM_BUILT', severity: 'MATERIAL', message: `Included forms: ${forms.join(', ')}. Live MeF transmission disabled.` }],
    authorityCitations: ['IRS MeF Submission Manifest Specification', 'Policy OV-10'],
    structuredResult: { includedForms: forms, manifestSha256: checksum, transmitted: false },
  };
}

export function runA39GovernmentResponseReserved(): never {
  const err: any = new Error('Agent A39 (Government Response Agent) is reserved and fail-closed pending explicit owner definition (OV-01).');
  err.status = 503;
  err.code = 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION';
  throw err;
}

export function runA40RejectionResolution(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const code = String(ctx.payload.rejection_code || 'UNKNOWN').toUpperCase();
  const remedies: Record<string, string> = {
    'IND-031-04': 'Prior-year AGI or Self-Select PIN mismatch — verify prior-year Form 1040 Line 11 or request IRS transcript.',
    'IND-517-01': 'Dependent SSN already claimed on another return — verify custody documentation or prepare paper filing.',
    'R0000-500-01': 'Primary taxpayer SSN and Last Name do not match SSA records — verify Social Security card spelling.',
  };
  const diagnosis = remedies[code] || `Unmapped MeF rejection code ${code} — escalate to CPA/EA workpaper review.`;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'HIGH',
    summary: `MeF rejection ${code} diagnosed: ${diagnosis}`,
    findings: [{ code: 'A40_MEF_REJECTION_DIAGNOSIS', severity: 'HIGH', message: diagnosis }],
    authorityCitations: ['IRS MeF Business Rules Error Reject Code Directory'],
    structuredResult: { rejectionCode: code, diagnosis, knownRule: Boolean(remedies[code]) },
  };
}

export function runA41TaxNotice(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const noticeCode = String(ctx.payload.notice_code || 'CP2000').toUpperCase();
  const noticeDateStr = String(ctx.payload.notice_date || new Date().toISOString().slice(0, 10));
  const noticeDateMs = Date.parse(noticeDateStr) || Date.now();
  const windowDays = noticeCode === 'CP3219A' ? 90 : noticeCode === 'CP2000' ? 30 : 30;
  const responseDeadlineIso = new Date(noticeDateMs + windowDays * 86_400_000).toISOString().slice(0, 10);

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: noticeCode === 'CP3219A' ? 'CRITICAL' : 'HIGH',
    summary: `IRS notice ${noticeCode} dated ${noticeDateStr}: statutory ${windowDays}-day response deadline is ${responseDeadlineIso}. CPA/EA action required.`,
    findings: [{ code: 'A41_NOTICE_DEADLINE_COMPUTED', severity: noticeCode === 'CP3219A' ? 'CRITICAL' : 'HIGH', message: `${noticeCode} requires human CPA/EA response by ${responseDeadlineIso}.`, metrics: { windowDays } }],
    authorityCitations: ['IRC §6213 Statutory Notice of Deficiency Deadlines'],
    structuredResult: { noticeCode, noticeDate: noticeDateStr, windowDays, responseDeadlineIso },
  };
}

export function runA42Amendment(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const originalTax = Math.trunc(Number(ctx.payload.original_tax_cents ?? 0));
  const correctedTax = Math.trunc(Number(ctx.payload.corrected_tax_cents ?? 0));
  const varianceCents = correctedTax - originalTax;
  const reason = String(ctx.payload.amendment_reason || 'Corrected information return (W-2C / 1099-C)');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: Math.abs(varianceCents) > 0 ? 'HIGH' : 'LOW',
    summary: `Amended return variance: ${varianceCents >= 0 ? `+${varianceCents}¢ additional tax` : `${Math.abs(varianceCents)}¢ refund claim`} (${reason}). Form 1040-X/1120-X requires CPA/EA approval.`,
    findings: [{ code: 'A42_AMENDMENT_VARIANCE', severity: 'HIGH', message: `Original ${originalTax}¢ → Corrected ${correctedTax}¢ (delta ${varianceCents}¢).`, metrics: { originalTax, correctedTax, varianceCents } }],
    authorityCitations: ['IRC §6511 Limitations on Credit or Refund', 'IRS Form 1040-X Instructions'],
    structuredResult: { originalTaxCents: originalTax, correctedTaxCents: correctedTax, varianceCents, reason },
  };
}
