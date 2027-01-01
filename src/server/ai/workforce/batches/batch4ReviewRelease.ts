import { a10ComparisonKey, validA10Principal } from '../../../../shared/a10ReviewHistory';
import { compareAmendment } from '../amendmentComparison';
import { assessNotice } from '../noticeAssessment';
import { rejectionPlan } from '../rejectionPlan';
import { filingChecklist } from '../filingChecklist';
import { signatureChecklist } from '../signatureChecklist';
import { qualityChecks, failedQualityChecks } from '../qualityChecks';
import { reviewChecklist } from '../reviewChecklist';
import { assessMateriality, conservativeMaterialityTier, MATERIALITY_SIGNALS, parseMaterialityPins } from '../materiality';
import { draftExceptions } from '../exceptionDrafts';
import type { Json } from '../../../../ai/types';
import { filingHandoff } from '../filingHandoff';
import {
  WorkforceError,
  type PreparationFacts,
  type ReturnFacts,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch4ReviewRelease.ts';



/** A32: Exception Agent — classifies open case exceptions and routes to responsible human reviewer role. */
export function runA32Exception(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  let drafts: ReturnType<typeof draftExceptions>;
  try { drafts = draftExceptions(payload.exceptions); }
  catch { throw new WorkforceError('INVALID_EXCEPTION_INPUT', 400); }
  const scope = ctx.scope;
  const sources = new Set<string>();
  const recorded = recordedFacts(ctx);
  const count = recorded?.open_points;
  const openPoints = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
  const routed = drafts.map(draft => {
    // An ambiguous source selection is not an authorized current evidence record.
    const candidates = ctx.evidence.filter(e => e.source_id === draft.source_id);
    const doc = candidates.length === 1 ? candidates[0] : undefined;
    if (draft.source_id && (!doc || doc.tenant_id !== scope.tenant_id ||
      doc.client_id !== scope.client_id || doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year ||
      doc.quarantine_status !== 'CLEAN' || doc.document_status !== 'VERIFIED' ||
      !Number.isSafeInteger(doc.document_version) || doc.document_version <= 0)) {
      throw new WorkforceError('EXCEPTION_SOURCE_UNAVAILABLE', 403);
    }
    if (doc && draft.expected_document_version !== null &&
      (doc.document_version !== draft.expected_document_version || doc.source_hash !== draft.expected_source_hash)) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }
    if (doc) sources.add(doc.source_id);
    const pin = doc && draft.expected_document_version !== null &&
      typeof doc.document_record_id === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(doc.document_record_id) &&
      typeof doc.source_hash === 'string' && /^[a-f0-9]{64}$/.test(doc.source_hash)
      ? { source_id: doc.source_id, document_record_id: doc.document_record_id,
        document_version: doc.document_version, source_hash: doc.source_hash } : null;
    const missing = [
      ...(!draft.task_id ? ['TASK_REFERENCE'] : []),
      ...(!draft.rule_version ? ['RULE_VERSION'] : []),
      ...(!draft.failure_ref ? ['FAILURE_REFERENCE'] : []),
      ...(!pin ? ['CURRENT_EVIDENCE_PIN'] : []),
    ];
    return { ...draft, document_version: doc?.document_version ?? null, evidence_pin: pin,
      missing_metadata: missing, task_verified: false, assignment_verified: false,
      source_contents_verified: false, failure_verified: false, resolution_written: false };
  });
  const criticalCount = routed.filter(row => row.blocking).length;
  const countGap = openPoints === null ? 'RECORDED_COUNT_UNAVAILABLE'
    : routed.length < openPoints ? 'FEWER_DRAFTS_THAN_RECORDED_OPEN_POINTS' : null;
  const incomplete = countGap !== null || routed.some(row => row.missing_metadata.length > 0);
  const summary = `Proposed ${routed.length} exception routes, ${criticalCount} high or critical.` +
    (openPoints === null ? ' Recorded open-point count unavailable.' : ` ${openPoints} recorded open points.`) +
    ' Human confirmation required; count comparison does not establish that the same exceptions were covered.';
  return {
    status: incomplete ? 'EVIDENCE_REQUIRED' : routed.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: criticalCount ? 'CRITICAL_EXCEPTIONS_ROUTED' : countGap ?? 'EXCEPTIONS_ROUTED_ADVISORY',
      severity: criticalCount ? 'HIGH' : incomplete ? 'WARNING' : 'INFO',
      summary, evidence_source_ids: [...sources],
      recommended_human_action: 'Verify each failed rule, official open point, task ownership and supporting evidence before assigning or resolving exceptions.',
    }],
    structured_data: { routed_exceptions: routed, critical_count: criticalCount,
      recorded_case_facts: recorded, recorded_open_point_count: openPoints, count_gap: countGap,
      official_exception_coverage_verified: false, assignment_written: false, official_exceptions_cleared: false },
  };
}


/** Counted by the server, never taken from the request. null: nothing is known. */
const recordedFacts = (ctx: WorkforceAgentContext) => {
  const facts = ctx.caseRecord?.preparationFacts;
  return facts ? { ...facts, ...(facts.returns ? { returns: { ...facts.returns } } : {}) } as PreparationFacts & Record<string, Json> : null;
};
/** A record can only refute what a person entered, never confirm it. Without records the entry stands. */
function onRecord(facts: PreparationFacts | null, key: Exclude<keyof ReturnFacts, 'current'>): boolean {
  const returns = facts?.returns;
  if (!returns || returns[key] === null) return true;
  return returns.current > 0 && returns[key] === returns.current;
}

/** A33: Risk & Materiality Agent — deterministic materiality scoring; NEVER authorizes automatic approval (OV-09). */
export function runA33RiskMateriality(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  let assessment: ReturnType<typeof assessMateriality>;
  let requestedPins: ReturnType<typeof parseMaterialityPins>;
  try { assessment = assessMateriality(payload); requestedPins = parseMaterialityPins(payload.risk_signal_evidence); }
  catch { throw new WorkforceError('INVALID_RISK_INPUT', 400); }
  const scope = ctx.scope;
  const documents = ctx.evidence.filter(e => e.tenant_id === scope.tenant_id && e.client_id === scope.client_id &&
    e.tax_case_id === scope.tax_case_id && e.tax_year === scope.tax_year && e.document_status === 'VERIFIED' &&
    e.quarantine_status === 'CLEAN' && Number.isSafeInteger(e.document_version) && e.document_version > 0);
  const pins: Record<string, { source_id: string; document_record_id: string; document_version: number; source_hash: string }> = {};
  for (const [key, requested] of Object.entries(requestedPins)) {
    const matching = ctx.evidence.filter(e => e.source_id === requested.source_id);
    const doc = matching.length === 1 ? matching[0] : undefined;
    if (!doc || !documents.includes(doc) || typeof doc.document_record_id !== 'string' ||
        !/^[a-zA-Z0-9_.:-]{1,128}$/.test(doc.document_record_id))
      throw new WorkforceError('RISK_SIGNAL_SOURCE_UNAVAILABLE', 403);
    if (requested.document_version !== doc.document_version || requested.source_hash !== doc.source_hash)
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    pins[key] = { source_id: doc.source_id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  }
  const recorded = recordedFacts(ctx);
  const count = recorded?.open_points;
  const openPoints = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
  const entered = payload.open_exceptions;
  const requiredSignals = MATERIALITY_SIGNALS.filter(s => s !== 'open_exceptions_by_severity' || typeof entered === 'number' && entered > 0);
  const missingPins = requiredSignals.filter(s => !pins[s]);
  const countGap = openPoints === null ? 'RECORDED_COUNT_UNAVAILABLE'
    : typeof entered === 'number' && entered < openPoints ? 'FEWER_ENTERED_THAN_RECORDED' : null;
  const provenance = {
    recorded_case_facts: recorded, recorded_open_point_count: openPoints, count_gap: countGap,
    entered_open_point_count: typeof entered === 'number' ? entered : null,
    risk_signal_evidence: pins, missing_signal_evidence: missingPins,
    risk_signals_verified: false, severity_inventory_verified: false, approved_thresholds_verified: false,
    auto_approval_permitted: false, human_review_required: true,
  };
  const sourceIds = documents.map(e => e.source_id);
  if (countGap === 'FEWER_ENTERED_THAN_RECORDED') return {
    status: 'EVIDENCE_REQUIRED', summary: `The case has ${openPoints} open points on record, ${entered} entered. No score is given.`,
    findings: [{ code: 'RISK_OPEN_POINTS_DIFFER', severity: 'HIGH', summary: `${openPoints} on record, ${entered} entered`,
      evidence_source_ids: sourceIds, recommended_human_action: 'Check the recorded open points and reconcile all risk signals.' }],
    structured_data: { ...provenance, missing_inputs: ['open_exceptions'], risk_score: null, score_provisional: true },
  };
  if (!assessment.complete) return {
    status: 'EVIDENCE_REQUIRED', summary: 'Incomplete risk signals require CPA/EA review.',
    findings: [{ code: 'RISK_INPUTS_MISSING', severity: 'WARNING', summary: assessment.missing.join(', '),
      evidence_source_ids: sourceIds, recommended_human_action: 'Confirm missing inputs before scoring.' }],
    structured_data: { ...provenance, missing_inputs: assessment.missing, risk_score: null, score_provisional: true },
  };
  const { absolute: score, absoluteTier, relativeTier, rationale } = assessment;
  const tier = conservativeMaterialityTier(absoluteTier, relativeTier);
  const gaps = [
    ...(countGap ? [countGap] : []),
    ...(missingPins.length ? ['SIGNAL_EVIDENCE_MISSING'] : []),
    ...(assessment.count > 0 && !rationale.exception_breakdown_supplied ? ['EXCEPTION_SEVERITY_BREAKDOWN_MISSING'] : []),
    ...(assessment.bps === null ? ['MATERIALITY_RATIO_UNAVAILABLE'] : []),
  ];
  const summary = `Provisional absolute score ${score}/100; conservative routing tier ${tier}.` +
    (rationale.requires_reconciliation ? ' Historical risk screens require reconciliation.' : '') +
    ' Thresholds and entered signals require independent CPA/EA validation (OV-09).';
  return {
    status: gaps.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary,
    findings: [{
      code: `RISK_TIER_${tier}`, severity: tier === 'CRITICAL' ? 'CRITICAL' : tier === 'HIGH' ? 'HIGH' : 'WARNING',
      summary, evidence_source_ids: sourceIds,
      authority_citations: ['TaxGuard OV-09 (Always Human Review)'],
      recommended_human_action: 'CPA/EA must reconcile both screens, validate the source contents and applicable thresholds, and document independent review.',
    }],
    structured_data: {
      ...provenance, risk_score: score, rationale, evidence_missing: gaps.length > 0,
      evidence_versions: documents.map(e => ({ source_id: e.source_id, document_version: e.document_version })),
      risk_tier: tier, score_provisional: true, evidence_gaps: gaps,
    },
    authority_citations: ['TaxGuard OV-09'],
  };
}


/** A34: Reviewer Agent — AI-assisted second-level review questions & evidence completeness (extends canonical A34). */
export function runA34ReviewerSupport(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, caseRecord: record, scope } = ctx;
  if (!record || record.tenant_id !== scope.tenant_id || record.tax_case_id !== scope.tax_case_id ||
      record.client_id !== scope.client_id || record.tax_year !== scope.tax_year ||
      actor.tenant_id !== scope.tenant_id || actor.status !== 'active' ||
      !['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(actor.role) ||
      actor.session_revoked === true || !validA10Principal(actor.uid) || actor.uid !== record.reviewer_uid ||
      !validA10Principal(record.preparer_uid) || !validA10Principal(record.client_uid) ||
      a10ComparisonKey(actor.uid) === a10ComparisonKey(record.preparer_uid) ||
      a10ComparisonKey(actor.uid) === a10ComparisonKey(record.client_uid) ||
      ![6, 10, 12, 13, 14].includes(record.active_stage) || !['ACTIVE', 'IN_REVIEW', 'READY'].includes(record.status))
    throw new WorkforceError('INDEPENDENT_REVIEW_REQUIRED', 403);
  let checklist: ReturnType<typeof reviewChecklist>;
  const recorded = recordedFacts(ctx), entered = payload.unresolved_diagnostics, serious = recorded?.serious_diagnostics ?? 0;
  const tooFew = typeof entered === 'number' && Number.isSafeInteger(entered) && entered >= 0 && serious > entered;
  try { checklist = reviewChecklist(tooFew ? { ...payload, unresolved_diagnostics: serious } : payload); }
  catch { throw new WorkforceError('INVALID_REVIEW_CHECKLIST', 400); }
  const { questions, sources, actions, workpapersComplete, unresolvedDiagnostics } = checklist;
  // Check scope and uniqueness before filtering so a verified row cannot mask a stale copy.
  const available = new Set<string>();
  const records = new Map<string, typeof ctx.evidence[number]>();
  for (const e of ctx.evidence) {
    if (!e || e.tenant_id !== scope.tenant_id || e.client_id !== scope.client_id ||
        e.tax_case_id !== scope.tax_case_id || e.tax_year !== scope.tax_year ||
        !validA10Principal(e.source_id) || available.has(a10ComparisonKey(e.source_id)))
      throw new WorkforceError('REVIEW_SOURCE_UNAVAILABLE', 403);
    available.add(a10ComparisonKey(e.source_id));
    if (e.document_record_id !== undefined) {
      if (!validA10Principal(e.document_record_id)) throw new WorkforceError('REVIEW_SOURCE_UNAVAILABLE', 403);
      const key = a10ComparisonKey(e.document_record_id);
      const prior = records.get(key);
      if (prior && (prior.document_version !== e.document_version || prior.source_hash !== e.source_hash ||
          prior.document_status !== e.document_status || prior.quarantine_status !== e.quarantine_status))
        throw new WorkforceError('REVIEW_SOURCE_UNAVAILABLE', 403);
      records.set(key, e);
    }
  }
  const selected = sources.length ? ctx.evidence.filter(e => sources.includes(e.source_id)) : ctx.evidence;
  // Count each blocked source once, with quarantine taking precedence.
  const blockers = { quarantine: 0, verification: 0, invalid_version: 0 };
  const docs = selected.filter(e => {
    if (e.quarantine_status !== 'CLEAN') blockers.quarantine++;
    else if (e.document_status !== 'VERIFIED') blockers.verification++;
    else if (!Number.isSafeInteger(e.document_version) || e.document_version <= 0) blockers.invalid_version++;
    else return true;
    return false;
  });
  const ids = new Set(docs.map(e => e.source_id));
  if (sources.length && docs.length !== sources.length)
    throw new WorkforceError('REVIEW_SOURCE_UNAVAILABLE', 403);
  const gaps = selected.length - docs.length;
  const generatedQuestions = [...questions, ...actions.map(a => a.message)];
  if (recorded?.open_points) generatedQuestions.push(`Close the ${recorded.open_points} open point(s) of the case.`);
  if (blockers.quarantine) generatedQuestions.push(`Request a quarantine review for ${blockers.quarantine} source(s).`);
  if (blockers.verification) generatedQuestions.push(`Confirm verification status for ${blockers.verification} source(s).`);
  if (blockers.invalid_version) generatedQuestions.push(`Obtain a valid document version for ${blockers.invalid_version} source(s).`);
  if (!docs.length) generatedQuestions.push('Attach a verified case document.');

  return {
    status: generatedQuestions.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Second-level review support generated ${generatedQuestions.length} review question(s); maker-checker separation preserved.`,
    findings: [
      {
        code: generatedQuestions.length ? 'REVIEW_QUESTIONS_IDENTIFIED' : 'REVIEW_SUPPORT_COMPLETE',
        severity: actions.length || gaps || !docs.length || recorded?.open_points ? 'HIGH' : 'INFO',
        summary: generatedQuestions.join(' ') || 'No additional review questions identified.',
        evidence_source_ids: [...ids],
        recommended_human_action: 'Independent reviewer (distinct from preparer) must complete Stage 13/14 attestation.',
      },
    ],
    structured_data: {
      distinct_verified_document_count: docs.every(e => validA10Principal(e.document_record_id))
        ? new Set(docs.map(e => a10ComparisonKey(e.document_record_id))).size : null,
      review_questions: generatedQuestions, verified_count: docs.length, unverified_count: gaps, evidence_blockers: blockers,
      evidence_versions: docs.map(e => ({ source_id: e.source_id, document_version: e.document_version })),
      attestation_recorded: false,
      workpapers_complete: workpapersComplete,
      unresolved_diagnostics: unresolvedDiagnostics,
      recorded_case_facts: recorded,
      workflow_advanced: false,
    },
  };
}

/** A35: Quality-Control Agent — independent final QC checklist audit prior to signature/release. */
export function runA35QualityControl(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord: record } = ctx;
  if (!record || record.tenant_id !== scope.tenant_id || record.client_id !== scope.client_id ||
      record.tax_case_id !== scope.tax_case_id || record.tax_year !== scope.tax_year ||
      actor.tenant_id !== scope.tenant_id || actor.status !== 'active' || actor.session_revoked === true ||
      !validA10Principal(actor.uid) || !validA10Principal(record.preparer_uid) ||
      (['reviewer', 'senior_reviewer'].includes(actor.role) && actor.uid !== record.reviewer_uid) ||
      !['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(actor.role) || a10ComparisonKey(actor.uid) === a10ComparisonKey(record.preparer_uid))
    throw new WorkforceError('QC_INDEPENDENT_ACCESS_REQUIRED', 403);
  let report: ReturnType<typeof qualityChecks>;
  const recorded = recordedFacts(ctx);
  try { report = qualityChecks(payload); }
  catch { throw new WorkforceError('QC_INVALID_INPUT', 400); }
  // Resolve uniqueness before eligibility so a blocked copy cannot be masked.
  const matches = report.source ? ctx.evidence.filter(e => typeof e.source_id === 'string' &&
    a10ComparisonKey(e.source_id) === a10ComparisonKey(report.source as string)) : [];
  const doc = matches[0];
  if (report.source && (!doc || matches.length !== 1 || !validA10Principal(doc.source_id) ||
      doc.source_id !== report.source || doc.tenant_id !== scope.tenant_id || doc.client_id !== scope.client_id ||
      doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year ||
      doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN' ||
      !Number.isSafeInteger(doc.document_version) || doc.document_version < 1))
    throw new WorkforceError('QC_SOURCE_UNAVAILABLE', 403);
  const checks = {
    ...report.checks,
    second_level_review_signed: report.checks.second_level_review_signed && onRecord(recorded, 'approved'),
    zero_critical_diagnostics: report.checks.zero_critical_diagnostics && !recorded?.serious_diagnostics,
    zero_open_exceptions: report.checks.zero_open_exceptions && !recorded?.open_points,
    reviewed_version_matches: !!doc && report.version !== null && doc.document_version === report.version,
    independent_review_assignment: validA10Principal(record.reviewer_uid) &&
      a10ComparisonKey(record.preparer_uid) !== a10ComparisonKey(record.reviewer_uid),
    case_available: ['ACTIVE', 'IN_REVIEW', 'READY'].includes(record.status),
  };
  const failed = failedQualityChecks(checks);

  return {
    status: failed.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: failed.length
      ? `Independent QC failed ${failed.length} gate(s): ${failed.join(', ')}.`
      : 'Independent QC checklist satisfied; awaiting CPA/EA formal release attestation.',
    findings: [
      {
        code: failed.length ? 'QC_CHECKLIST_GAPS' : 'QC_CHECKLIST_SATISFIED',
        severity: failed.length ? 'HIGH' : 'INFO',
        summary: failed.length ? `Unmet QC gates: ${failed.join(', ')}.` : 'All QC checklist items confirmed.',
        evidence_source_ids: doc ? [doc.source_id] : [],
        recommended_human_action: 'CPA/EA completes formal QC sign-off in Quality Control Queue.',
      },
    ],
    structured_data: { checks, failed_checks: failed, recorded_case_facts: recorded, qc_approved: false,
      reviewed_version: report.version, evidence_version: doc?.document_version ?? null,
      open_exceptions: report.exceptions, critical_diagnostics: report.diagnostics, release_authorized: false },
  };
}

/** A36: Signature Readiness Agent — verifies Form 8879/8878 prerequisites before taxpayer signature; never signs. */
export function runA36SignatureReadiness(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  let report: ReturnType<typeof signatureChecklist>;
  const recorded = recordedFacts(ctx);
  try { report = signatureChecklist(payload); }
  catch { throw new WorkforceError('INVALID_SIGNATURE_INPUT', 400); }
  const { scope, actor, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) || actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      caseRecord.tenant_id !== scope.tenant_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_year !== scope.tax_year ||
      !validA10Principal(caseRecord.client_uid) || a10ComparisonKey(actor.uid) === a10ComparisonKey(caseRecord.client_uid) ||
      !['accountant', 'operations', 'reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(actor.role))
    throw new WorkforceError('SIGNATURE_SCOPE_DENIED', 403);
  const records = new Set<string>();
  const docs = report.ids.map(id => {
    // A blocked or stale alias must not disappear during eligibility filtering.
    const matches = ctx.evidence.filter(e => typeof e.source_id === 'string' &&
      a10ComparisonKey(e.source_id) === a10ComparisonKey(id));
    const doc = matches[0];
    if (!doc || matches.length !== 1 || !validA10Principal(id) || doc.source_id !== id ||
        doc.tenant_id !== scope.tenant_id || doc.client_id !== scope.client_id ||
        doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year ||
        doc.quarantine_status !== 'CLEAN' || doc.document_status !== 'VERIFIED' ||
        !Number.isSafeInteger(doc.document_version) || doc.document_version <= 0)
      throw new WorkforceError('SIGNATURE_SOURCE_UNAVAILABLE', 403);
    if (doc.document_record_id !== undefined) {
      if (!validA10Principal(doc.document_record_id) || records.has(a10ComparisonKey(doc.document_record_id)))
        throw new WorkforceError('SIGNATURE_SOURCE_UNAVAILABLE', 403);
      records.add(a10ComparisonKey(doc.document_record_id));
    }
    return doc;
  });
  const knownCount = (n: unknown): number | null =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
  const current = knownCount(recorded?.returns?.current);
  const approved = knownCount(recorded?.returns?.approved);
  const qualityPassed = knownCount(recorded?.returns?.quality_passed);
  const authorized = knownCount(recorded?.returns?.authorized);
  const released = knownCount(recorded?.returns?.released);
  const openPoints = knownCount(recorded?.open_points);
  const serious = knownCount(recorded?.serious_diagnostics);
  const allCurrent = (n: number | null) => current !== null && current > 0 && n === current;
  const countsAvailable = current !== null && [approved, qualityPassed, authorized, released]
    .every(n => n !== null && n <= current);
  const rolePin = (id: string | null) => {
    const doc = docs.find(d => d.source_id === id);
    return doc && validA10Principal(doc.document_record_id) && typeof doc.source_hash === 'string' &&
      /^[a-f0-9]{64}$/.test(doc.source_hash)
      ? { source_id: doc.source_id, document_record_id: doc.document_record_id,
          document_version: doc.document_version, source_hash: doc.source_hash } : null;
  };
  const signaturePins = { return: rolePin(report.returnId), package: rolePin(report.packageId), consent: rolePin(report.consentId) };
  const checks = {
    ...report.checks,
    qc_approved: report.checks.qc_approved && onRecord(recorded, 'quality_passed'),
    final_return_locked: report.checks.final_return_locked && onRecord(recorded, 'authorized'),
    package_current: report.checks.package_current && onRecord(recorded, 'released'),
    zero_open_exceptions: report.checks.zero_open_exceptions && !recorded?.open_points,
    case_available: ['ACTIVE', 'IN_REVIEW', 'READY'].includes(caseRecord.status),
    approved_version_matches: docs.some(d => d.source_id === report.returnId && d.document_version === report.approved),
    recorded_open_point_count_available: openPoints !== null,
    recorded_serious_diagnostics_clear: serious === 0,
    recorded_return_counts_available: countsAvailable,
    recorded_current_returns_approved: allCurrent(approved),
    recorded_current_returns_quality_passed: allCurrent(qualityPassed),
    recorded_current_returns_authorized: allCurrent(authorized),
    recorded_current_returns_released: allCurrent(released),
    signature_evidence_pins_complete: Object.values(signaturePins).every(pin => pin !== null),
  };
  const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);

  return {
    status: missing.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: missing.length
      ? `Signature readiness blocked by ${missing.length} unmet prerequisite(s): ${missing.join(', ')}.`
      : 'Checklist metadata and recorded counts are consistent. Staff must verify package/consent contents and approval before routing.',
    findings: [
      {
        code: missing.length ? 'SIGNATURE_PREREQUISITES_UNMET' : 'SIGNATURE_PREREQUISITES_MET',
        severity: missing.length ? 'WARNING' : 'INFO',
        summary: missing.length ? `Missing: ${missing.join(', ')}.` : 'Metadata checks complete. Human confirmation required.',
        evidence_source_ids: report.ids,
        authority_citations: ['IRS Form 8879 e-File Signature Authorization'],
        recommended_human_action: 'Authorized staff initiates taxpayer signature request; AI never signs.',
      },
    ],
    structured_data: { checks, unmet_prerequisites: missing, recorded_case_facts: recorded, signature_applied: false, routing_authorized: false,
      approved_return_version: report.approved, package_return_version: report.packaged, consent_return_version: report.consent,
      package_issued_at_ms: report.issued, package_expires_at_ms: report.expires,
      evidence_versions: docs.map(d => ({ source_id: d.source_id, document_version: d.document_version })),
      signature_evidence_pins: signaturePins,
      signature_evidence_states: ctx.evidence.map(e => [e.source_id, e.document_status]).sort((a, b) => a[0].localeCompare(b[0])),
      recorded_signature_counts: { current, approved, quality_passed: qualityPassed, authorized, released,
        open_points: openPoints, serious_diagnostics: serious },
      recorded_signature_counts_complete: countsAvailable && openPoints !== null && serious !== null,
      return_identity_verified: false, consent_contents_verified: false, package_contents_verified: false,
      taxpayer_identity_attested: false },
    authority_citations: ['IRS Form 8879'],
  };
}

/** A37: Filing Readiness Agent — checks whether all pre-filing gates are met; never submits or files. */
export function runA37FilingReadiness(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) || actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(actor.role) ||
      caseRecord.tenant_id !== scope.tenant_id || caseRecord.client_id !== scope.client_id ||
      caseRecord.tax_case_id !== scope.tax_case_id || caseRecord.tax_year !== scope.tax_year)
    throw new WorkforceError('FILING_SCOPE_DENIED', 403);
  let report: ReturnType<typeof filingChecklist>;
  try { report = filingChecklist(payload); }
  catch { throw new WorkforceError('INVALID_FILING_INPUT', 400); }
  const ids: string[] = [];
  const usedDocuments = new Set<string>();
  const records = report.records.map(row => {
    if (!row.source_id) return { ...row, document_version: null };
    const id = row.source_id;
    // Detect conflicting aliases before filtering by scope or verification.
    const matches = ctx.evidence.filter(e => typeof e.source_id === 'string' &&
      a10ComparisonKey(e.source_id) === a10ComparisonKey(id));
    const doc = matches[0];
    if (!doc || matches.length !== 1 || !validA10Principal(id) || doc.source_id !== id ||
        doc.tenant_id !== scope.tenant_id || doc.client_id !== scope.client_id ||
        doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year ||
        doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN' ||
        !Number.isSafeInteger(doc.document_version) || doc.document_version < 1)
      throw new WorkforceError('FILING_SOURCE_UNAVAILABLE', 403);
    if (doc.document_record_id !== undefined) {
      if (!validA10Principal(doc.document_record_id) || usedDocuments.has(a10ComparisonKey(doc.document_record_id)))
        throw new WorkforceError('FILING_SOURCE_UNAVAILABLE', 403);
      usedDocuments.add(a10ComparisonKey(doc.document_record_id));
    }
    ids.push(doc.source_id);
    return { ...row, document_version: doc.document_version };
  });
  const recorded = recordedFacts(ctx);
  const checks = {
    ...report.checks,
    form_8879_signed: report.checks.form_8879_signed && onRecord(recorded, 'signed'),
    cpa_release_recorded: report.checks.cpa_release_recorded && onRecord(recorded, 'authorized'),
    zero_blocking_diagnostics: report.checks.zero_blocking_diagnostics && !recorded?.serious_diagnostics,
    zero_open_points: !recorded?.open_points,
    case_ready: caseRecord.status === 'READY',
    return_version_current: records.some(r => r.kind === 'return' && r.document_version !== null &&
      r.document_version === r.return_version),
  };
  const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);

  return {
    status: missing.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: missing.length
      ? `Filing readiness NOT MET (${missing.join(', ')}). Live e-file remains disabled.`
      : 'Supplied metadata matches. Authorized filer must verify signatures and release records.',
    findings: [
      {
        code: missing.length ? 'FILING_GATES_UNMET' : 'FILING_GATES_VERIFIED_ADVISORY',
        severity: missing.length ? 'HIGH' : 'INFO',
        summary: missing.length ? `Unmet filing gates: ${missing.join(', ')}.` : 'Metadata checks complete. Human verification pending.',
        evidence_source_ids: ids,
        recommended_human_action: 'Authorized human filer reviews final authorization queue.',
      },
    ],
    structured_data: { checks, unmet_gates: missing, recorded_case_facts: recorded, evidence_records: records, filing_authorized: false, filing_transmitted: false },
  };
}

/** A38: Filing Agent — builds submission package manifest & checksums ONLY; live transmission stays blocked (OV-10). */
export function runA38FilingManifest(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { scope, actor, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
       actor.tenant_id !== scope.tenant_id || actor.status !== 'active' ||
      !['cpa', 'ea', 'senior_reviewer'].includes(actor.role) ||
      caseRecord.tenant_id !== scope.tenant_id || caseRecord.client_id !== scope.client_id ||
      caseRecord.tax_case_id !== scope.tax_case_id || caseRecord.tax_year !== scope.tax_year)
    throw new WorkforceError('HANDOFF_SCOPE_DENIED', 403);
  let draft: ReturnType<typeof filingHandoff>;
  try { draft = filingHandoff(scope, payload); }
  catch { throw new WorkforceError('INVALID_FILING_HANDOFF', 400); }
  const { forms, checksum: manifestHash, blockers, source, version } = draft;
  const matches = source ? ctx.evidence.filter(e => typeof e.source_id === 'string' &&
    a10ComparisonKey(e.source_id) === a10ComparisonKey(source)) : [];
  const doc = matches[0];
  if (source && (!validA10Principal(source) || matches.length !== 1 || !doc || doc.source_id !== source ||
      doc.tenant_id !== scope.tenant_id || doc.client_id !== scope.client_id ||
      doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year || doc.document_status !== 'VERIFIED' ||
      doc.quarantine_status !== 'CLEAN' || !Number.isSafeInteger(doc.document_version) || doc.document_version < 1))
    throw new WorkforceError('HANDOFF_SOURCE_UNAVAILABLE', 403);
  if (doc && version !== undefined && doc.document_version !== version) blockers.push('STALE_PACKAGE');
  if (caseRecord.status !== 'READY') blockers.push('CASE_NOT_READY');
  const recorded = recordedFacts(ctx);
  if (recorded?.open_points || recorded?.serious_diagnostics || !onRecord(recorded, 'authorized') || !onRecord(recorded, 'signed'))
    blockers.push('CASE_RECORDS_INCOMPLETE');
  const needsCorrection = blockers.length > 0;
  blockers.push('EXPLICIT_FILER_AUTHORIZATION_REQUIRED');
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Prepared advisory filing manifest (${forms.length} form(s), checksum ${manifestHash.slice(0, 12)}...). Live IRS/state transmission is strictly disabled per OV-10.`,
    findings: [
      {
        code: 'FILING_MANIFEST_PREPARED_TRANSMISSION_BLOCKED',
        severity: needsCorrection ? 'WARNING' : 'INFO',
        summary: 'Package manifest assembled for authorized human filer inspection; no external transmission occurred.',
        evidence_source_ids: doc ? [doc.source_id] : [],
        authority_citations: ['TaxGuard OV-10 (Live Filing Disabled)'],
        recommended_human_action: 'Authorized human filer verifies manifest checksum; live e-file requires separate owner cutover.',
      },
    ],
    structured_data: {
      handoff_status: needsCorrection ? 'CORRECTION_REQUIRED' : 'AWAITING_FILER_REVIEW',
      included_forms: forms,
      recorded_case_facts: recorded,
      manifest_sha256: manifestHash, manifest_schema: 'A38-v2', blockers,
      requested_package_version: version ?? null, evidence_version: doc?.document_version ?? null,
      filing_authorized: false,
      live_transmission_performed: false,
      external_submission_allowed: false,
    },
    authority_citations: ['TaxGuard OV-10'],
  };
}

/**
 * A39: Government Response Agent — RESERVED / UNASSIGNED per owner decision OV-01.
 * Fails closed until the owner supplies a formal responsibility definition and reviewer role.
 */
export function runA39GovernmentResponseReserved(): never {
  throw new WorkforceError('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', 503, {
    agent_id: 'A39',
    owner_decision: 'OV-01',
  });
}

/** A40: Rejection Resolution Agent — diagnoses IRS/state MeF rejection codes and proposes corrective workpapers. */
export function runA40RejectionResolution(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { scope, actor, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !REVIEW_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.tax_case_id !== scope.tax_case_id || caseRecord.client_id !== scope.client_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('REJECTION_SCOPE_DENIED', 403);
  let plan: ReturnType<typeof rejectionPlan>;
  try { plan = rejectionPlan(payload); }
  catch { throw new WorkforceError('INVALID_REJECTION_INPUT', 400); }
  function evidence(id: unknown) {
    if (id === undefined) return null;
    if (!validA10Principal(id)) throw new WorkforceError('INVALID_REJECTION_INPUT', 400);
    const matches = ctx.evidence.filter(e => typeof e.source_id === 'string' &&
      a10ComparisonKey(e.source_id) === a10ComparisonKey(id));
    const doc = matches[0];
    if (matches.length !== 1 || !doc || doc.source_id !== id || doc.tenant_id !== scope.tenant_id ||
        doc.client_id !== scope.client_id || doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year ||
        (doc.document_record_id !== undefined && !validA10Principal(doc.document_record_id)) ||
        doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN' ||
        !Number.isSafeInteger(doc.document_version) || doc.document_version < 1)
      throw new WorkforceError('REJECTION_SOURCE_UNAVAILABLE', 403);
    return doc;
  }
  const notice = evidence(plan.notice);
  const snapshot = evidence(plan.snapshot);
  if (notice?.document_record_id && snapshot?.document_record_id &&
      a10ComparisonKey(notice.document_record_id) === a10ComparisonKey(snapshot.document_record_id))
    throw new WorkforceError('REJECTION_SOURCE_UNAVAILABLE', 403);
  const gaps: string[] = [];
  if (!notice) gaps.push('REJECTION_NOTICE_REQUIRED');
  if (!snapshot) gaps.push('RETURN_SNAPSHOT_REQUIRED');
  if (!plan.version) gaps.push('REJECTED_VERSION_REQUIRED');
  else if (snapshot && snapshot.document_version !== plan.version) gaps.push('RETURN_VERSION_MISMATCH');
  return {
    status: gaps.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: gaps.length ? 'Confirm the rejection notice and matching return version before correction.'
      : 'Draft correction plan requires independent confirmation of the rejection and return.',
    findings: [{
      code: 'REJECTION_' + plan.category, severity: 'HIGH', summary: plan.remediation,
      evidence_source_ids: [notice, snapshot].flatMap(doc => doc ? [doc.source_id] : []),
      recommended_human_action: plan.known ? 'Preparer must verify the rejection and document changes.' : 'Escalate for CPA/EA review.',
    }],
    structured_data: {
      next_action: gaps.length ? 'COLLECT_EVIDENCE' : plan.known ? 'PREPARER_REVIEW' : 'CPA_EA_ESCALATION',
      rejection_code: plan.code, diagnosis_category: plan.category, recommended_remediation: plan.remediation,
      correction_steps: plan.steps, evidence_gaps: gaps, rejected_return_version: plan.version ?? null,
      notice_version: notice?.document_version ?? null, snapshot_version: snapshot?.document_version ?? null,
      return_modified: false, resubmission_authorized: false },
  };
}

/** A41: Tax Notice Agent — classifies IRS/state notices (CP2000, CP14, LTR) and calculates response window for CPA/EA. */
export function runA41TaxNotice(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !REVIEW_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('NOTICE_SCOPE_DENIED', 403);
  let notice: ReturnType<typeof assessNotice>;
  try { notice = assessNotice(payload); }
  catch { throw new WorkforceError('TAX_NOTICE_INVALID_INPUT', 400); }
  const expected = payload.notice_document_version;
  if (expected !== undefined && (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 1))
    throw new WorkforceError('TAX_NOTICE_INVALID_INPUT', 400);
  const source = notice.source as string | null | undefined;
  const matches = source ? ctx.evidence.filter(e => typeof e.source_id === 'string' &&
    a10ComparisonKey(e.source_id) === a10ComparisonKey(source)) : [];
  const doc = matches[0];
  if (source && (!validA10Principal(source) || !doc || matches.length !== 1 || doc.source_id !== source ||
      doc.tenant_id !== scope.tenant_id || doc.client_id !== scope.client_id ||
      doc.tax_case_id !== scope.tax_case_id || doc.tax_year !== scope.tax_year || !['RELEASED', 'VERIFIED'].includes(doc.document_status) ||
      doc.quarantine_status !== 'CLEAN' || !Number.isSafeInteger(doc.document_version) || doc.document_version < 1))
    throw new WorkforceError('NOTICE_SOURCE_UNAVAILABLE', 403);
  const nextAction = !doc ? 'OBTAIN_NOTICE'
    : expected !== undefined && expected !== doc.document_version ? 'REFRESH_NOTICE_METADATA'
    : notice.kind === 'MANUAL_CLASSIFICATION' ? 'CLASSIFY_NOTICE'
    : !notice.proposed ? 'VERIFY_PRINTED_DATE' : 'CPA_EA_REVIEW';
  const due = nextAction === 'CPA_EA_REVIEW' ? notice.proposed : null;
  const summary = due ? `${notice.code} candidate date ${due} requires CPA/EA verification.`
    : 'Immediately verify the notice and applicable deadline. No deadline inferred.';
  return {
    status: due ? 'REVIEW_REQUIRED' : 'EVIDENCE_REQUIRED',
    summary,
    findings: [{ code: 'GOVERNMENT_NOTICE_CLASSIFIED', severity: due ? notice.severity : 'CRITICAL',
      summary, evidence_source_ids: doc ? [doc.source_id] : [], recommended_human_action: nextAction === 'REFRESH_NOTICE_METADATA'
        ? 'Immediately recheck the code and printed date against the current notice version.' : notice.action }],
    structured_data: { next_action: nextAction, requested_document_version: (expected as number | undefined) ?? null,
      notice_code: notice.code, notice_date: notice.date, deadline_kind: notice.kind,
      proposed_due_date: due, calculated_due_date: null, response_window_days: null,
      printed_interval_days: due ? notice.days : null, document_version: doc?.document_version ?? null,
      deadline_confirmed: false, response_sent: false },
  };
}

/** A42: Amendment Agent — computes original vs. corrected line variances & Form 1040-X/1120-X workflow items. */
export function runA42Amendment(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (!caseRecord || actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !REVIEW_ROLES.some(role => role === actor.role) || caseRecord.tenant_id !== scope.tenant_id ||
      caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
      caseRecord.tax_year !== scope.tax_year) throw new WorkforceError('AMENDMENT_SCOPE_DENIED', 403);
  let comparison: ReturnType<typeof compareAmendment>;
  try { comparison = compareAmendment(payload); }
  catch { throw new WorkforceError('AMENDMENT_INVALID_INPUT', 400); }
  const { originalTax, correctedTax, varianceCents: netChange, changes, steps, filing, procedure } = comparison;
  function verifiedSource(id: string, version: number) {
    const matches = ctx.evidence.filter(e => typeof e.source_id === 'string' &&
      a10ComparisonKey(e.source_id) === a10ComparisonKey(id));
    const doc = matches[0];
    if (!validA10Principal(id) || !doc || matches.length !== 1 || doc.source_id !== id ||
        doc.document_version !== version || doc.tenant_id !== scope.tenant_id ||
        doc.client_id !== scope.client_id || doc.tax_case_id !== scope.tax_case_id ||
        doc.tax_year !== scope.tax_year || doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN')
      throw new WorkforceError('AMENDMENT_SOURCE_UNAVAILABLE', 403);
    return doc;
  }
  const original = payload.original_filing_source_id;
  const ids = new Set<string>();
  if (original !== undefined) {
    if (!validA10Principal(original) || original.length > 128 || filing === null)
      throw new WorkforceError('AMENDMENT_INVALID_INPUT', 400);
    ids.add(verifiedSource(original, filing).source_id);
  } else if (filing !== null) {
    steps.unshift('OBTAIN_ORIGINAL_FILING_SOURCE');
  }
  for (const change of changes) ids.add(verifiedSource(change.source, change.version).source_id);
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Amendment analysis: tax delta ${netChange} cents (${originalTax} → ${correctedTax}). CPA/EA review required before preparing amended return.`,
    findings: [
      {
        code: 'AMENDMENT_WORKFLOW_IDENTIFIED',
        severity: 'HIGH',
        summary: `Tax change of ${netChange} cents. ${changes.length} changed items require verification.`,
        evidence_source_ids: [...ids],
        authority_citations: ['IRC §6511 (Refund Statute of Limitations)', 'Form 1040-X / 1120-X Instructions'],
        recommended_human_action: 'CPA/EA must verify statute of limitations and authorize formal amended return engagement.',
      },
    ],
    structured_data: { original_filing_source_id: (original as string | undefined) ?? null, original_version_matched: original !== undefined,
      original_tax_cents: originalTax, corrected_tax_cents: correctedTax, net_change_cents: netChange, changes, steps, filing, procedure, amendment_filed: false },
    authority_citations: ['IRC §6511'],
  };
}

const REVIEW_ROLES = ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'] as const;

export const BATCH_4_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A32', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'RISK_QC',
    overview_name: 'Exception Agent', workflow_stages: [11, 12, 13],
    allowed_roles: REVIEW_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'exceptions'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA32Exception',
    handler: runA32Exception,
  },
  {
    agent_id: 'A33', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'RISK_QC',
    overview_name: 'Risk & Materiality Agent', workflow_stages: [12, 13, 14],
    allowed_roles: REVIEW_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'gross_income_cents', 'disputed_position_cents', 'open_exceptions', 'has_foreign_reporting', 'foreign_reporting', 'open_exceptions_by_severity', 'risk_signal_evidence'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA33RiskMateriality',
    handler: runA33RiskMateriality,
  },
  {
    agent_id: 'A34', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'RISK_QC',
    overview_name: 'Reviewer Agent', workflow_stages: [6, 10, 12, 13, 14],
    allowed_roles: ['reviewer', 'senior_reviewer', 'cpa', 'ea'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'review_questions', 'workpapers_complete', 'unresolved_diagnostics', 'evidence_source_ids'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA34ReviewerSupport',
    handler: runA34ReviewerSupport,
  },
  {
    agent_id: 'A35', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'RISK_QC',
    overview_name: 'Quality-Control Agent', workflow_stages: [14, 15],
    allowed_roles: ['reviewer', 'senior_reviewer', 'cpa', 'ea'], required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'second_level_review_signed', 'critical_diagnostics', 'reconciliations_tied', 'citations_verified',
      'open_exceptions', 'reviewed_version', 'return_source_id'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA35QualityControl',
    handler: runA35QualityControl,
  },
  {
    agent_id: 'A36', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Signature Readiness Agent', workflow_stages: [15, 16],
    allowed_roles: ['accountant', 'operations', 'reviewer', 'senior_reviewer', 'cpa', 'ea'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'qc_approved', 'taxpayer_identity_verified', 'open_exceptions', 'final_return_locked',
      'identity_verified', 'approved_return_version', 'package_return_version', 'consent_return_version', 'consent_active',
      'package_issued_at_ms', 'package_expires_at_ms', 'return_source_id', 'package_source_id', 'consent_source_id'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA36SignatureReadiness',
    handler: runA36SignatureReadiness,
  },
  {
    agent_id: 'A37', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Filing Readiness Agent', workflow_stages: [16, 17],
    allowed_roles: ['reviewer', 'senior_reviewer', 'cpa', 'ea'], required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'form_8879_signed', 'cpa_release_recorded', 'blocking_diagnostics', 'filing_authorization_confirmed',
      'package_validated', 'return_source_id', 'signature_source_id', 'release_source_id', 'authorization_source_id',
      'validation_source_id', 'return_version', 'signature_return_version', 'release_return_version',
      'authorization_return_version', 'validation_return_version'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'CRITICAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA37FilingReadiness',
    handler: runA37FilingReadiness,
  },
  {
    agent_id: 'A38', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Filing Agent', workflow_stages: [17],
    allowed_roles: ['cpa', 'ea', 'senior_reviewer'], required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'included_forms', 'package_source_id', 'package_version', 'readiness_passed'], authorized_tools: ['filing.prepare'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'CPA_EA', risk_level: 'CRITICAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA38FilingManifest',
    handler: runA38FilingManifest,
  },
  {
    agent_id: 'A39', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Government Response Agent (Reserved — OV-01)', workflow_stages: [],
    allowed_roles: [], required_reviewer_role: 'UNASSIGNED',
    permitted_decisions: [],
    authorized_inputs: [], authorized_tools: [],
    data_classes: ['INTERNAL'], output_audience: 'CPA_EA', risk_level: 'CRITICAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA39GovernmentResponseReserved',
    handler: runA39GovernmentResponseReserved,
  },
  {
    agent_id: 'A40', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Rejection Resolution Agent', workflow_stages: [17, 18],
    allowed_roles: REVIEW_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'rejection_code', 'rejection_source_id', 'return_source_id', 'rejected_return_version'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'STAFF_PREPARER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA40RejectionResolution',
    handler: runA40RejectionResolution,
  },
  {
    agent_id: 'A41', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Tax Notice Agent', workflow_stages: [18],
    allowed_roles: REVIEW_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'notice_code', 'notice_date', 'notice_source_id', 'printed_due_date', 'notice_document_version'], authorized_tools: ['workflow.read', 'tax_authority.search'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA41TaxNotice',
    handler: runA41TaxNotice,
  },
  {
    agent_id: 'A42', batch_id: 'BATCH_4_REVIEW_RELEASE', category: 'SIGN_FILE_RESOLVE',
    overview_name: 'Amendment Agent', workflow_stages: [18],
    allowed_roles: REVIEW_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'ESCALATE'],
    authorized_inputs: ['scope', 'original_tax_cents', 'corrected_tax_cents', 'amendment_reason', 'amendment_items', 'original_filing_version', 'procedure_id', 'original_filing_source_id'],
    authorized_tools: ['workflow.read', 'calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA42Amendment',
    handler: runA42Amendment,
  },
]);
