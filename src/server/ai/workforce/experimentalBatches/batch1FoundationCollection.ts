import type { WorkforceAgentContext } from '../contracts';
import { runA10DuplicateIndicator } from '../batches/batch1FoundationCollection';
/**
 * TaxGuard AI Workforce — Batch 1: Foundation & Document Collection (A00–A11)
 *
 * Specialized deterministic domain handlers. Every handler produces structured,
 * evidence-linked advisories and never mutates authoritative tax/document records.
 */

import crypto from 'crypto';
import type { SpecializedAgentContext, SpecializedAgentFinding, SpecializedAgentOutput } from '../types';

export function runA00SupervisorOrchestrator(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const targetAgents: string[] = Array.isArray(ctx.payload.target_agents) ? ctx.payload.target_agents.map(String) : [];
  const blockedTargets = targetAgents.filter((a) => a.toUpperCase() === 'A39');
  const stage = ctx.workflowStage;
  const recommendedBatch =
    stage <= 3
      ? 'BATCH_1_FOUNDATION_COLLECTION'
      : stage <= 6
        ? 'BATCH_2_ACCOUNTING'
        : stage <= 10
          ? 'BATCH_3_TAX_PREPARATION'
          : stage <= 15
            ? 'BATCH_4_REVIEW_RELEASE'
            : 'BATCH_5_PRACTICE_OPERATIONS';

  const findings: SpecializedAgentFinding[] = [
    {
      code: 'A00_STAGE_ROUTING_PLAN',
      severity: blockedTargets.length > 0 ? 'HIGH' : 'LOW',
      message: `Stage ${stage} routed to ${recommendedBatch}; ${targetAgents.length} requested target agent(s) evaluated.`,
      metrics: { stage, requestedCount: targetAgents.length, blockedReservedCount: blockedTargets.length },
    },
  ];
  if (blockedTargets.length > 0) {
    findings.push({
      code: 'A00_A39_RESERVED_BLOCKED',
      severity: 'CRITICAL',
      message: 'Agent A39 is reserved and fail-closed per owner decision OV-01; excluded from orchestration plan.',
    });
  }

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: blockedTargets.length > 0 ? 'HIGH' : 'LOW',
    summary: `Orchestration plan prepared for Stage ${stage} (${recommendedBatch}); human reviewer authorization required before invoking downstream agents.`,
    findings,
    authorityCitations: ['TaxGuard Canonical 18-Stage Workflow', 'AI Governance Policy OV-01'],
    structuredResult: { recommendedBatch, allowedTargets: targetAgents.filter((a) => a.toUpperCase() !== 'A39'), blockedTargets },
  };
}

export function runA01ClientOnboarding(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const requiredFields = ['legal_name', 'filing_status', 'state_residency', 'irc_7216_consent', 'engagement_signed'];
  const missing = requiredFields.filter((k) => !ctx.payload[k]);
  const completenessPct = Math.round(((requiredFields.length - missing.length) / requiredFields.length) * 100);
  const findings: SpecializedAgentFinding[] =
    missing.length > 0
      ? [{ code: 'A01_ONBOARDING_INCOMPLETE', severity: 'HIGH', message: `Missing onboarding prerequisites: ${missing.join(', ')}.`, metrics: { completenessPct } }]
      : [{ code: 'A01_ONBOARDING_COMPLETE', severity: 'LOW', message: 'All core client onboarding metadata and consent markers are present.', metrics: { completenessPct: 100 } }];

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: missing.length > 0 ? 'HIGH' : 'LOW',
    summary: `Onboarding completeness evaluated at ${completenessPct}% (${missing.length} missing item(s)).`,
    findings,
    authorityCitations: ['IRC §7216 Consent Standards', 'TaxGuard Stage 01 Onboard Checklist'],
    structuredResult: { completenessPct, missingFields: missing },
  };
}

export function runA02IdentityVerification(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const idExpiresOn = ctx.payload.id_expires_on ? Date.parse(String(ctx.payload.id_expires_on)) : NaN;
  const nameMatches = ctx.payload.name_matches_tax_record !== false;
  const expired = Number.isFinite(idExpiresOn) && idExpiresOn < Date.now();
  const findings: SpecializedAgentFinding[] = [];
  if (expired) {
    findings.push({ code: 'A02_ID_EXPIRED', severity: 'CRITICAL', message: 'Submitted government ID appears expired and cannot clear KYC verification.' });
  }
  if (!nameMatches) {
    findings.push({ code: 'A02_NAME_MISMATCH', severity: 'HIGH', message: 'Taxpayer identity name does not match prior tax record; human reconciliation required.' });
  }
  if (findings.length === 0) {
    findings.push({ code: 'A02_IDENTITY_CONSISTENT', severity: 'LOW', message: 'Identity evidence metadata is consistent and unexpired.' });
  }

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: expired ? 'CRITICAL' : !nameMatches ? 'HIGH' : 'LOW',
    summary: `Identity evidence review complete (${findings.length} finding(s)); human KYC sign-off mandatory.`,
    findings,
    authorityCitations: ['IRS Publication 4557 Taxpayer Identity Verification'],
    structuredResult: { expired, nameMatches },
  };
}

export function runA03Engagement(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const entityType = String(ctx.payload.entity_type || 'INDIVIDUAL').toUpperCase();
  const states: string[] = Array.isArray(ctx.payload.states) ? ctx.payload.states.map(String) : ['FEDERAL'];
  const checklist = [
    `Engagement letter scope for ${entityType}`,
    'IRC §7216 disclosure/use consent execution',
    `Jurisdiction fee schedule covering ${states.join(', ')}`,
  ];
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Engagement checklist prepared for ${entityType} across ${states.length} jurisdiction(s).`,
    findings: [{ code: 'A03_ENGAGEMENT_SCOPE', severity: 'MATERIAL', message: `Prepared ${checklist.length} engagement checklist items for human review.`, metrics: { stateCount: states.length } }],
    authorityCitations: ['Circular 230 §10.22', 'IRC §7216'],
    structuredResult: { entityType, states, checklist },
  };
}

export function runA04TaxOrganizer(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const answers = (ctx.payload.answers && typeof ctx.payload.answers === 'object' ? ctx.payload.answers : ctx.payload) as Record<string, any>;
  const triggeredSchedules: string[] = ['Form 1040'];
  if (answers.hasSelfEmployment || answers.schedule_c) triggeredSchedules.push('Schedule C', 'Schedule SE');
  if (answers.hasRentalProperty || answers.schedule_e) triggeredSchedules.push('Schedule E');
  if (answers.hasInvestments || answers.hasCrypto) triggeredSchedules.push('Schedule D', 'Form 8949');
  if (answers.hasForeignAccounts) triggeredSchedules.push('FinCEN Form 114 (FBAR)', 'Form 8938');

  const requiredQs: string[] = Array.isArray(ctx.payload.required_questions) ? ctx.payload.required_questions : [];
  const unanswered = requiredQs.filter((q) => answers[q] === undefined || answers[q] === null || answers[q] === '');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: answers.hasForeignAccounts ? 'HIGH' : 'MATERIAL',
    summary: `Organizer analysis triggered ${triggeredSchedules.length} schedule(s) with ${unanswered.length} unanswered question(s).`,
    findings: [
      {
        code: 'A04_SCHEDULES_TRIGGERED',
        severity: answers.hasForeignAccounts ? 'HIGH' : 'LOW',
        message: `Triggered schedules: ${triggeredSchedules.join(', ')}.`,
        metrics: { scheduleCount: triggeredSchedules.length, unansweredCount: unanswered.length },
      },
    ],
    authorityCitations: ['IRS Form 1040 Schedule Trigger Matrix'],
    structuredResult: { triggeredSchedules, unanswered },
  };
}

export function runA05DocumentIntake(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const docs: Array<Record<string, any>> = Array.isArray(ctx.payload.documents) ? ctx.payload.documents : [];
  const unclean = docs.filter((d) => String(d.scan_status || '').toUpperCase() !== 'CLEAN');
  const unsupported = docs.filter((d) => !['application/pdf', 'image/png', 'image/jpeg', 'text/csv'].includes(String(d.mime_type || 'application/pdf')));
  const findings: SpecializedAgentFinding[] = [];
  if (unclean.length > 0) {
    findings.push({ code: 'A05_UNCLEAN_SCAN_BLOCKED', severity: 'CRITICAL', message: `${unclean.length} file(s) lack CLEAN malware scan attestation.` });
  }
  if (unsupported.length > 0) {
    findings.push({ code: 'A05_UNSUPPORTED_MIME', severity: 'HIGH', message: `${unsupported.length} file(s) use disallowed MIME types.` });
  }
  if (findings.length === 0) {
    findings.push({ code: 'A05_INTAKE_CLEAN', severity: 'LOW', message: `${docs.length} intake document(s) passed metadata and clean-scan gate.` });
  }

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: unclean.length > 0 ? 'CRITICAL' : unsupported.length > 0 ? 'HIGH' : 'LOW',
    summary: `Document intake gate evaluated ${docs.length} document(s): ${unclean.length} unclean, ${unsupported.length} unsupported MIME.`,
    findings,
    authorityCitations: ['TaxGuard Document Security Policy', 'Stage 02 Clean-Scan Gate'],
    structuredResult: { total: docs.length, uncleanCount: unclean.length, unsupportedCount: unsupported.length },
  };
}

export function runA06DocumentClassification(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const descriptors: Array<{ id?: string; fileName?: string }> = Array.isArray(ctx.payload.document_descriptors)
    ? ctx.payload.document_descriptors
    : [];
  const classified = descriptors.map((d) => {
    const name = String(d.fileName || '').toLowerCase();
    let category = 'UNCLASSIFIED_REVIEW';
    if (name.includes('w2c') || name.includes('w-2c')) category = 'W-2C';
    else if (name.includes('w2') || name.includes('w-2')) category = 'W-2';
    else if (name.includes('1099-nec')) category = '1099-NEC';
    else if (name.includes('1099-int')) category = '1099-INT';
    else if (name.includes('1099-div')) category = '1099-DIV';
    else if (name.includes('1099-b')) category = '1099-B';
    else if (name.includes('k-1') || name.includes('k1')) category = 'SCHEDULE_K1';
    else if (name.includes('1098')) category = '1098';
    return { id: d.id || 'unknown', fileName: d.fileName || '', proposedCategory: category };
  });

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Classified ${classified.length} tax document descriptor(s) into canonical form categories awaiting reviewer confirmation.`,
    findings: [{ code: 'A06_CLASSIFICATION_PROPOSAL', severity: 'MATERIAL', message: `Proposed categories for ${classified.length} document(s).` }],
    authorityCitations: ['IRS Information Return Taxonomy'],
    structuredResult: { classified },
  };
}

export function runA07OcrExtraction(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const providerEnabled = process.env.TAXGUARD_OCR_ENABLED === 'true' || Boolean(ctx.payload.provider_extractions);
  if (!providerEnabled) {
    return {
      status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED',
      riskLevel: 'HIGH',
      summary: 'OCR extraction is unavailable because no owner-approved OCR provider is configured; manual human data entry is required.',
      findings: [
        {
          code: 'A07_OCR_PROVIDER_UNCONFIGURED',
          severity: 'HIGH',
          message: 'Fail-closed: TAXGUARD_OCR_ENABLED is not active and no lineage-verified provider extractions were supplied.',
        },
      ],
      authorityCitations: ['TaxGuard AI Governance Policy — OCR Fail-Closed Gate'],
      structuredResult: { ocrProviderConfigured: false, extractedFields: {} },
    };
  }

  const extractions = ctx.payload.provider_extractions || {};
  const lineageHash = crypto.createHash('sha256').update(JSON.stringify(extractions)).digest('hex');
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: 'Lineage-verified OCR extraction fields prepared for human preparer confirmation.',
    findings: [{ code: 'A07_OCR_LINEAGE_VERIFIED', severity: 'MATERIAL', message: `OCR extraction lineage SHA-256: ${lineageHash.slice(0, 16)}...` }],
    authorityCitations: ['TaxGuard Document Lineage Standard'],
    structuredResult: { ocrProviderConfigured: true, lineageHash, extractedFields: extractions },
  };
}

export function runA08DocumentValidation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const fields = (ctx.payload.extracted_fields && typeof ctx.payload.extracted_fields === 'object' ? ctx.payload.extracted_fields : {}) as Record<string, any>;
  const wages = Number(fields.box1_wages_cents ?? 0);
  const withholding = Number(fields.box2_withholding_cents ?? 0);
  const findings: SpecializedAgentFinding[] = [];
  if (withholding > wages && wages > 0) {
    findings.push({ code: 'A08_WITHHOLDING_EXCEEDS_WAGES', severity: 'CRITICAL', message: 'Federal withholding exceeds Box 1 wages; probable OCR or source error.' });
  }
  if (fields.tax_year && Number(fields.tax_year) !== ctx.taxYear) {
    findings.push({ code: 'A08_TAX_YEAR_MISMATCH', severity: 'HIGH', message: `Document tax year (${fields.tax_year}) does not match case tax year (${ctx.taxYear}).` });
  }
  if (findings.length === 0) {
    findings.push({ code: 'A08_MATH_INVARIANTS_PASSED', severity: 'LOW', message: 'Extracted field math invariants and tax-year checks passed.' });
  }

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: findings.some((f) => f.severity === 'CRITICAL') ? 'CRITICAL' : findings.some((f) => f.severity === 'HIGH') ? 'HIGH' : 'LOW',
    summary: `Cross-validated extracted document fields (${findings.length} check(s)).`,
    findings,
    authorityCitations: ['IRS W-2 / 1099 Mathematical Validation Rules'],
    structuredResult: { wages, withholding, issuesCount: findings.filter((f) => f.severity !== 'LOW').length },
  };
}

export function runA09MissingDocument(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const expected: string[] = Array.isArray(ctx.payload.expected_document_types) ? ctx.payload.expected_document_types.map(String) : [];
  const receivedSet = new Set(
    (Array.isArray(ctx.payload.received_document_types) ? ctx.payload.received_document_types : []).map((s: any) => String(s).toUpperCase())
  );
  const missing = expected.filter((t) => !receivedSet.has(t.toUpperCase()));
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: missing.length > 0 ? 'HIGH' : 'LOW',
    summary: `Missing-document comparison found ${missing.length} outstanding document type(s) out of ${expected.length} expected.`,
    findings: [
      {
        code: missing.length > 0 ? 'A09_MISSING_EVIDENCE' : 'A09_ALL_EXPECTED_RECEIVED',
        severity: missing.length > 0 ? 'HIGH' : 'LOW',
        message: missing.length > 0 ? `Missing document types: ${missing.join(', ')}.` : 'All expected prior-year and organizer documents received.',
        metrics: { expectedCount: expected.length, missingCount: missing.length },
      },
    ],
    authorityCitations: ['TaxGuard Stage 02 Completeness Policy'],
    structuredResult: { expected, missing },
  };
}

export function runA10DuplicateDetection(ctx: SpecializedAgentContext, authorized?: WorkforceAgentContext): SpecializedAgentOutput {
  // Only the server's authorized projection may supply document metadata.
  if (!authorized || ctx.agentId !== 'A10' || !ctx.actorUid?.trim() ||
      ctx.actorUid !== authorized.actor.uid || ctx.actorRole !== authorized.actor.role ||
      ctx.workflowStage !== authorized.workflow_stage || ctx.tenantId !== authorized.scope.tenant_id ||
      ctx.clientId !== authorized.scope.client_id || ctx.taxCaseId !== authorized.scope.tax_case_id ||
      ctx.taxYear !== authorized.scope.tax_year || authorized.caseRecord?.active_stage !== 3) {
    throw Object.assign(new Error('A10_SCOPE_DENIED'), { code: 'A10_SCOPE_DENIED', status: 403 });
  }
  const docs = authorized.evidence;
  const result = runA10DuplicateIndicator(authorized, {});
  const groups = result.structured_data.duplicate_groups;
  if (!Array.isArray(groups)) throw new Error('A10_INVALID_RESULT');
  const duplicateGroups = groups.map(group => {
    if (!group || typeof group !== 'object' || Array.isArray(group) ||
        typeof group.source_hash !== 'string' || !Array.isArray(group.document_record_ids) ||
        group.document_record_ids.length < 2 || !group.document_record_ids.every(id => typeof id === 'string')) {
      throw new Error('A10_INVALID_RESULT');
    }
    return { sha256: group.source_hash, documentIds: group.document_record_ids };
  });

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: duplicateGroups.length > 0 ? 'MATERIAL' : 'LOW',
    summary: `Exact SHA-256 byte-duplicate inspection completed across ${docs.length} document(s): ${duplicateGroups.length} duplicate group(s) detected. Advisory only (never declares fraud or deletes documents).`,
    findings: [
      {
        code: duplicateGroups.length > 0 ? 'A10_EXACT_BYTE_DUPLICATE' : 'A10_NO_DUPLICATES',
        severity: duplicateGroups.length > 0 ? 'MATERIAL' : 'LOW',
        message: duplicateGroups.length > 0 ? `${duplicateGroups.length} exact SHA-256 duplicate group(s) flagged for human disposition.` : 'No exact SHA-256 duplicate documents found.',
        metrics: { inspectedCount: docs.length, duplicateGroupCount: duplicateGroups.length },
      },
    ],
    authorityCitations: ['TaxGuard Owner Decision OV-01 — Narrow A10 Byte-Duplicate Scope'],
    structuredResult: { duplicateGroups, fraudDeclared: false, documentsMutated: false },
  };
}

export function runA11EvidenceChain(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const sourceIds: unknown = ctx.payload.evidence_source_ids;
  const facts: unknown = ctx.payload.case_facts;
  const validId = (id: unknown): id is string =>
    typeof id === 'string' && id.length > 0 && id.trim() === id;
  const sources = new Set<string>();
  const keys = new Set<string>();
  const unlinkedFactKeys: string[] = [];
  const invalid = (): SpecializedAgentOutput => ({
    status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED',
    riskLevel: 'HIGH',
    summary: 'Evidence chain requires complete, unambiguous source and fact records.',
    findings: [{ code: 'A11_INVALID_CHAIN_INPUT', severity: 'HIGH',
      message: 'Check source IDs, fact keys and missing values before retrying.' }],
    authorityCitations: ['TaxGuard Evidence-to-Conclusion Traceability Standard'],
    structuredResult: { linkedCount: 0, unlinkedFactKeys: [] },
  });
  // Legacy drafts omit scope. Explicit claims must agree with the dispatch context.
  const scope = {
    tenant_id: ctx.tenantId, client_id: ctx.clientId, tax_case_id: ctx.taxCaseId, tax_year: ctx.taxYear,
    tenantId: ctx.tenantId, clientId: ctx.clientId, taxCaseId: ctx.taxCaseId, taxYear: ctx.taxYear,
  };
  const expected = Object.entries(scope);
  const matchesScope = (record: Record<string, unknown>) =>
    expected.every(([key, value]) => !(key in record) || record[key] === value);
  if (!validId(ctx.tenantId) || !validId(ctx.clientId) || !validId(ctx.taxCaseId) ||
      !Number.isInteger(ctx.taxYear) || ctx.taxYear < 2000 || ctx.taxYear > 2200 ||
      !matchesScope(ctx.payload)) return invalid();
  if (!Array.isArray(sourceIds) || !Array.isArray(facts) || !facts.length) return invalid();
  for (const id of sourceIds) {
    if (!validId(id) || sources.has(id)) return invalid();
    sources.add(id);
  }
  // Supplied metadata can flag a stale draft, but cannot authorize a source.
  const inventory: unknown = ctx.payload.evidence_versions;
  const hashes = new Map<string, string>();
  const validHash = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const versions = new Map<string, number>();
  const dispositions = new Map<string, string>();
  const blockedFactKeys: string[] = [];
  const staleFactKeys: string[] = [];
  const validVersion = (v: unknown): v is number =>
    typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
  if (inventory !== undefined) {
    if (!Array.isArray(inventory)) return invalid();
    for (const row of inventory) {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          !sources.has(row.source_id) || versions.has(row.source_id) ||
          !matchesScope(row) || !validVersion(row.document_version)) return invalid();
      // Legacy version-only drafts remain advisory. If either status is supplied,
      // require both checks before counting a link.
      if ('document_status' in row || 'quarantine_status' in row) {
        const disposition = row.quarantine_status !== 'CLEAN' ? 'BLOCKED'
          : row.document_status === 'VERIFIED' || row.document_status === 'RELEASED'
            ? row.document_status : 'UNRELEASED';
        dispositions.set(row.source_id, disposition);
      }
      if (row.source_hash !== undefined) {
        if (!validHash(row.source_hash)) return invalid();
        hashes.set(row.source_id, row.source_hash);
      }
      versions.set(row.source_id, row.document_version);
    }
  }
  for (const fact of facts) {
    if (!fact || typeof fact !== 'object' || Array.isArray(fact) ||
        !matchesScope(fact) || !validId(fact.factKey) || keys.has(fact.factKey) || fact.value == null) return invalid();
    if ('workpaperId' in fact || 'requirementId' in fact) {
      const validReference = (id: unknown) =>
        typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
      if (!validReference(fact.workpaperId) || !validReference(fact.requirementId)) return invalid();
    }
    if (fact.sourceHash !== undefined && !validHash(fact.sourceHash)) return invalid();
    keys.add(fact.factKey);
    if (fact.sourceVersion !== undefined && !validVersion(fact.sourceVersion)) return invalid();
    if (!validId(fact.sourceId) || !sources.has(fact.sourceId)) {
      unlinkedFactKeys.push(fact.factKey);
    } else if (inventory !== undefined || fact.sourceVersion !== undefined || fact.sourceHash !== undefined) {
      const current = versions.get(fact.sourceId);
      const disposition = dispositions.get(fact.sourceId);
      if (disposition === 'BLOCKED' || disposition === 'UNRELEASED') blockedFactKeys.push(fact.factKey);
      else if (current === undefined || fact.sourceVersion === undefined) unlinkedFactKeys.push(fact.factKey);
      else if (current !== fact.sourceVersion) staleFactKeys.push(fact.factKey);
      else if (fact.sourceHash !== undefined) {
        const hash = hashes.get(fact.sourceId);
        if (!hash) unlinkedFactKeys.push(fact.factKey);
        else if (hash !== fact.sourceHash) staleFactKeys.push(fact.factKey);
      }
    }
  }
  // Selection and fact order are incidental. Preserve ordered arrays inside fact values.
  const orderedFacts = [...facts].sort((a, b) =>
    a.factKey < b.factKey ? -1 : a.factKey > b.factKey ? 1 : 0);
  // Only propose links for eligible evidence. Never copy the fact value into the draft.
  const excluded = new Set([...unlinkedFactKeys, ...staleFactKeys, ...blockedFactKeys]);
  const proposedLinks = orderedFacts
    .filter(fact => fact.workpaperId !== undefined && !excluded.has(fact.factKey))
    .map(fact => ({
      factKey: fact.factKey, requirementId: fact.requirementId, workpaperId: fact.workpaperId,
      sourceId: fact.sourceId, sourceVersion: fact.sourceVersion ?? null,
    }));
  const stableKeys = (_key: string, value: unknown): unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  };
  const chainHash = crypto.createHash('sha256').update(JSON.stringify({
    tenantId: ctx.tenantId, clientId: ctx.clientId, taxCaseId: ctx.taxCaseId,
    taxYear: ctx.taxYear, sourceIds: [...sources].sort(), facts: orderedFacts,
    dispositions: dispositions.size ? [...dispositions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) : undefined,
    hashes: hashes.size ? [...hashes].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) : undefined,
    versions: inventory === undefined ? undefined : [...versions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
  }, stableKeys)).digest('hex');
  const missing = unlinkedFactKeys.length + staleFactKeys.length + blockedFactKeys.length;
  const findings: SpecializedAgentFinding[] = [];
  if (blockedFactKeys.length) findings.push({
    code: 'A11_SOURCE_NOT_CLEARED', severity: 'HIGH',
    message: `${blockedFactKeys.length} fact(s) require clean, released or verified evidence.`,
  });
  if (staleFactKeys.length) findings.push({
    code: 'A11_STALE_SOURCE_VERSION', severity: 'HIGH',
    message: `${staleFactKeys.length} fact(s) reference a different document version or content hash.`,
  });
  if (unlinkedFactKeys.length) findings.push({
    code: 'A11_UNLINKED_CASE_FACTS', severity: 'HIGH',
    message: `${unlinkedFactKeys.length} fact(s) lack a matching source, version or content hash.`,
  });
  if (!missing) findings.push({
    code: 'A11_EVIDENCE_CHAIN_DRAFT', severity: 'LOW',
    message: 'References match the supplied list. Confirm source authorization and current versions.',
  });
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: missing ? 'HIGH' : 'LOW',
    summary: `Draft evidence chain links ${facts.length - missing} of ${facts.length} facts. Preparer review required.`,
    findings,
    authorityCitations: ['TaxGuard Evidence-to-Conclusion Traceability Standard'],
    structuredResult: { chainHashVersion: 2, chainHash, proposedLinks, linkedCount: facts.length - missing, unlinkedFactKeys, staleFactKeys, blockedFactKeys },
  };
}
