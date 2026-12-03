import { ALLOWED_DOCUMENT_TYPES } from '../../../documentUploadValidation';
import type { Json } from '../../../../ai/types';
import { inspectSelectedDocumentDuplicates } from '../../documents/DocumentDuplicateAdvisory';
import type { EvidenceMetadata } from '../../capabilities/contracts';
import { sha256Json } from '../authority';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
  type WorkforceFinding,
} from '../contracts';

const INTAKE_EXTENSIONS = new Set(Object.values(ALLOWED_DOCUMENT_TYPES).flat());

const SRC = 'src/server/ai/workforce/batches/batch1FoundationCollection.ts';

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
}

/** A00: Supervisor / Orchestrator — builds a deterministic bounded multi-agent plan across stages. */
export function runA00SupervisorOrchestrator(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const requestedAgents = strArray(payload.target_agents);
  const stage = ctx.caseRecord?.active_stage ?? ctx.workflow_stage;
  const recommended =
    requestedAgents.length > 0
      ? requestedAgents.filter(id => /^A(?:[0-5][0-9]|60)$/.test(id) && id !== 'A39')
      : stage <= 3
        ? ['A01', 'A05', 'A06', 'A09', 'A10']
        : stage <= 7
          ? ['A12', 'A13', 'A16']
          : stage <= 12
            ? ['A18', 'A28', 'A30', 'A31']
            : ['A32', 'A34', 'A35', 'A36', 'A37'];

  const blockedReserved = requestedAgents.includes('A39');
  const findings: WorkforceFinding[] = [
    {
      code: blockedReserved ? 'RESERVED_AGENT_EXCLUDED' : 'BOUNDED_PLAN_CREATED',
      severity: blockedReserved ? 'WARNING' : 'INFO',
      summary: blockedReserved
        ? `Bounded plan assembled for stage ${stage} (${recommended.join(', ')}); A39 was excluded because it remains reserved pending owner definition (OV-01).`
        : `Bounded advisory plan assembled for stage ${stage}: ${recommended.join(', ')}. Each step requires independent governance and human review.`,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: 'Confirm stage routing plan before launching individual bounded advisories.',
    },
  ];

  return {
    status: 'ADVISORY',
    summary: `Orchestration plan for stage ${stage} covering ${recommended.length} bounded agent(s); no autonomous dispatch performed.`,
    findings,
    structured_data: {
      workflow_stage: stage,
      planned_agents: recommended,
      excluded_reserved_agents: blockedReserved ? ['A39'] : [],
      autonomous_dispatch: false,
    },
    authority_citations: ['TaxGuard Canonical Routing Boundary (A00)', 'TaxGuard OV-01'],
  };
}

/** A01: Client Onboarding Agent — checks required onboarding fields and missing client setup artifacts. */
export function runA01ClientOnboarding(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const requiredFields = ['legal_name', 'entity_type', 'filing_jurisdiction', 'contact_email', 'engagement_signed'];
  const provided = (payload.profile && typeof payload.profile === 'object' ? payload.profile : {}) as Record<string, unknown>;
  const missing = requiredFields.filter(f => !provided[f]);
  const findings: WorkforceFinding[] = missing.length
    ? [
        {
          code: 'ONBOARDING_ITEMS_MISSING',
          severity: 'WARNING',
          summary: `Missing ${missing.length} required onboarding field(s): ${missing.join(', ')}.`,
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'Follow up with client to complete missing onboarding records before Stage 2.',
        },
      ]
    : [
        {
          code: 'ONBOARDING_PROFILE_COMPLETE',
          severity: 'INFO',
          summary: 'All required onboarding fields are recorded in metadata; ready for staff verification.',
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'Verify onboarding checklist and advance case gate manually.',
        },
      ];
  return {
    status: missing.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: missing.length
      ? `Onboarding incomplete: ${missing.length} missing field(s).`
      : 'Onboarding profile metadata complete; staff review required.',
    findings,
    structured_data: { missing_fields: missing, checked_fields: requiredFields, completeness_ratio: Number(((requiredFields.length - missing.length) / requiredFields.length).toFixed(2)) },
  };
}

/** A02: Identity Verification Agent — reviews identity evidence consistency without auto-verifying identity. */
export function runA02IdentityVerification(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const idExpiry = typeof payload.id_expires_on === 'string' ? payload.id_expires_on : null;
  const nameMatches = payload.name_matches_tax_record === true;
  const expired = idExpiry ? Date.parse(idExpiry) < Date.now() : true;
  const issues: string[] = [];
  if (!nameMatches) issues.push('TAXPAYER_NAME_MISMATCH');
  if (expired) issues.push('GOVERNMENT_ID_EXPIRED_OR_MISSING');
  if (ctx.evidence.length === 0) issues.push('IDENTITY_EVIDENCE_MISSING');

  return {
    status: issues.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: issues.length
      ? `Identity review flagged ${issues.length} inconsistency item(s); staff verification required.`
      : 'Identity metadata checks passed; human staff attestation still required to mark verified.',
    findings: [
      {
        code: issues.length ? 'IDENTITY_INCONSISTENCY_FLAGGED' : 'IDENTITY_METADATA_CONSISTENT',
        severity: issues.length ? 'HIGH' : 'INFO',
        summary: issues.length ? `Flagged: ${issues.join(', ')}.` : 'Government ID metadata and taxpayer name alignment checked.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Perform human identity review in compliance with firm KYC procedures.',
      },
    ],
    structured_data: { issues, identity_marked_verified: false, name_matches: nameMatches, id_expired_or_missing: expired },
  };
}

/** A03: Engagement Agent — determines required engagement workflow from entity type & filing scope. */
export function runA03Engagement(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const entityType = typeof payload.entity_type === 'string' ? payload.entity_type.toUpperCase() : 'INDIVIDUAL';
  const states = strArray(payload.states);
  const workflows: Record<string, string[]> = {
    INDIVIDUAL: ['Form 1040 Engagement Letter', 'Tax Organizer', 'Consent to Disclose/Use (IRC 7216)'],
    S_CORP: ['Form 1120-S Engagement Letter', 'Shareholder Basis & K-1 Schedule', 'Officer Compensation Review'],
    PARTNERSHIP: ['Form 1065 Engagement Letter', 'Partner Capital Account Schedule', 'Operating Agreement Review'],
    C_CORP: ['Form 1120 Engagement Letter', 'M-1/M-3 Book-to-Tax Schedule', 'Corporate Governance Confirmation'],
    LLC: ['Entity Classification Election Check (Form 8832/2553)', 'Tax Engagement Letter', 'State Nexus Questionnaire'],
  };
  const requiredWorkflow = [...(workflows[entityType] ?? workflows.INDIVIDUAL)];
  if (states.length > 1) requiredWorkflow.push(`Multi-State Apportionment Scope (${states.join(', ')})`);

  return {
    status: 'ADVISORY',
    summary: `Determined ${requiredWorkflow.length} engagement workflow prerequisite(s) for ${entityType} (${ctx.scope.tax_year}).`,
    findings: [
      {
        code: 'ENGAGEMENT_WORKFLOW_PROPOSED',
        severity: 'INFO',
        summary: `Proposed engagement scope for ${entityType} with ${states.length} state jurisdiction(s).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Review and issue formal engagement letter through staff approval.',
      },
    ],
    structured_data: { entity_type: entityType, states, required_workflow_items: requiredWorkflow },
    authority_citations: ['IRC §7216 Client Consent Rules', 'Circular 230 Engagement Standards'],
  };
}

/** A04: Tax Organizer Agent — evaluates taxpayer questionnaire responses for unanswered sections & triggered schedules. */
export function runA04TaxOrganizer(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const answers = (payload.answers && typeof payload.answers === 'object' ? payload.answers : {}) as Record<string, unknown>;
  const triggeredSchedules: string[] = [];
  if (answers.has_business_income) triggeredSchedules.push('Schedule C');
  if (answers.has_rental_property) triggeredSchedules.push('Schedule E');
  if (answers.has_capital_transactions) triggeredSchedules.push('Schedule D / Form 8949');
  if (answers.has_foreign_accounts) triggeredSchedules.push('Schedule B Part III / FinCEN 114');
  if (answers.has_itemized_deductions) triggeredSchedules.push('Schedule A');
  const unanswered = strArray(payload.required_questions).filter(q => answers[q] === undefined || answers[q] === null || answers[q] === '');

  return {
    status: unanswered.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: `Organizer evaluated: ${triggeredSchedules.length} schedule(s) triggered, ${unanswered.length} unanswered required item(s).`,
    findings: [
      {
        code: unanswered.length ? 'ORGANIZER_INCOMPLETE' : 'ORGANIZER_ANALYZED',
        severity: unanswered.length ? 'WARNING' : 'INFO',
        summary: unanswered.length
          ? `Unanswered required organizer questions: ${unanswered.join(', ')}.`
          : `Triggered schedules: ${triggeredSchedules.join(', ') || 'Core Form 1040 only'}.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Confirm triggered schedules and request client answers for any unanswered questions.',
      },
    ],
    structured_data: { triggered_schedules: triggeredSchedules, unanswered_questions: unanswered },
  };
}

/** A05: Document Intake Agent — controls incoming document metadata, file types, and clean-scan compliance. */
export function runA05DocumentIntake(
  ctx: WorkforceAgentContext,
  _payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const missingFormat = ctx.evidence.filter(e => !e.file_extension?.trim());
  const unsupported = ctx.evidence.filter(e => e.file_extension?.trim() && !INTAKE_EXTENSIONS.has(e.file_extension.trim().toLowerCase()));
  if (missingFormat.length) {
    return {
      status: 'REVIEW_REQUIRED',
      summary: 'Some documents lack the format metadata needed for intake review.',
      findings: [{
        code: 'DOCUMENT_FORMAT_METADATA_MISSING',
        severity: 'WARNING',
        summary: `Format metadata is missing for ${missingFormat.length} document(s).`,
        evidence_source_ids: missingFormat.map(e => e.source_id),
        recommended_human_action: 'Verify each document format against its vault record before accepting intake.',
      }, ...(unsupported.length ? [{
        code: 'UNSUPPORTED_DOCUMENT_FORMAT',
        severity: 'WARNING' as const,
        summary: `Unsupported formats found on ${unsupported.length} document(s).`,
        evidence_source_ids: unsupported.map(e => e.source_id),
        recommended_human_action: 'Review the unsupported formats before accepting intake.',
      }] : [])],
      structured_data: {
        total_documents: ctx.evidence.length,
        unsupported_source_ids: unsupported.map(e => e.source_id),
        missing_format_source_ids: missingFormat.map(e => e.source_id),
      },
    };
  }
  return {
    status: unsupported.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Intake check inspected ${ctx.evidence.length} clean authorized document(s); ${unsupported.length} unsupported extension(s).`,
    findings: [
      {
        code: unsupported.length ? 'UNSUPPORTED_DOCUMENT_FORMAT' : 'DOCUMENT_INTAKE_VERIFIED',
        severity: unsupported.length ? 'WARNING' : 'INFO',
        summary: unsupported.length
          ? `Unsupported formats found on ${unsupported.length} document(s).`
          : `All ${ctx.evidence.length} authorized document(s) passed intake format and clean-quarantine verification.`,
        evidence_source_ids: (unsupported.length ? unsupported : ctx.evidence).map(e => e.source_id),
        recommended_human_action: 'Confirm intake acceptance in Stage 3 document queue.',
      },
    ],
    structured_data: {
      total_documents: ctx.evidence.length,
      unsupported_source_ids: unsupported.map(e => e.source_id),
    },
  };
}

/** A06: Document Classification Agent — proposes deterministic tax-form classifications from validated intake descriptors. */
export function runA06DocumentClassification(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const descriptors = payload.document_descriptors;
  const selectedIds = new Set(ctx.evidence.map(e => e.source_id));
  const hints = new Map<string, string>();

  if (descriptors !== undefined) {
    if (!descriptors || typeof descriptors !== 'object' || Array.isArray(descriptors)) {
      throw new WorkforceError('A06_INVALID_DOCUMENT_DESCRIPTORS', 400);
    }
    for (const [id, value] of Object.entries(descriptors)) {
      if (!selectedIds.has(id) || typeof value !== 'string' || !value.trim() || value.length > 256) {
        throw new WorkforceError('A06_INVALID_DOCUMENT_DESCRIPTORS', 400);
      }
      hints.set(id, value);
    }
  }

  const rules: ReadonlyArray<readonly [RegExp, string]> = [
    [/\bW[ -]?2\b/, 'FORM_W2'],
    [/\b1099[ -]?NEC\b/, 'FORM_1099_NEC'],
    [/\b1099[ -]?INT\b/, 'FORM_1099_INT'],
    [/\b1099[ -]?DIV\b/, 'FORM_1099_DIV'],
    [/\b(?:1099[ -]?B|BROKERAGE)\b/, 'FORM_1099_B'],
    [/\bK[ -]?1\b/, 'SCHEDULE_K1'],
    [/\b1098\b/, 'FORM_1098'],
    [/\b(?:RECEIPTS?|INVOICES?)\b/, 'EXPENSE_RECEIPT'],
  ];

  const classifications = ctx.evidence.map(e => {
    const descriptor = hints.get(e.source_id) ?? '';
    const metadata = (e.document_type ?? '').toUpperCase().replaceAll('_', ' ');
    const hint = descriptor.toUpperCase().replaceAll('_', ' ');
    const candidates = rules.filter(([pattern]) => pattern.test(metadata) || pattern.test(hint));
    return {
      source_id: e.source_id,
      document_record_id: e.document_record_id,
      proposed_class: candidates.length === 1 ? candidates[0][1] : 'UNCLASSIFIED_REQUIRES_REVIEW',
    };
  });

  const unclassified = classifications.filter(c => c.proposed_class === 'UNCLASSIFIED_REQUIRES_REVIEW');

  return {
    status: unclassified.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Classified ${classifications.length} document(s); ${unclassified.length} require manual classification.`,
    findings: [
      {
        code: unclassified.length ? 'UNCLASSIFIED_DOCUMENTS_FOUND' : 'DOCUMENTS_CLASSIFIED_ADVISORY',
        severity: unclassified.length ? 'WARNING' : 'INFO',
        summary: `Proposed tax-form labels generated for ${classifications.length} document(s) (${unclassified.length} unclassified).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Reviewer must confirm proposed document classifications before extraction.',
      },
    ],
    structured_data: { classifications, unclassified_count: unclassified.length },
  };
}

/**
 * A07: OCR Extraction Agent — strictly gated on configured approved OCR provider + verifiable lineage.
 * Never fabricates extracted tax figures when no approved OCR provider is configured.
 */
export function runA07OcrExtraction(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (!ctx.ocrConfig.configured || !ctx.ocrConfig.approved_provider_id || !ctx.ocrConfig.lineage_signing_enabled) {
    return {
      status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED',
      summary:
        'OCR extraction unavailable: no approved OCR provider with verifiable lineage is configured. Route document to manual data entry and reviewer verification.',
      findings: [
        {
          code: 'OCR_PROVIDER_UNCONFIGURED',
          severity: 'WARNING',
          summary:
            'A07 requires an owner-approved OCR provider and cryptographic document lineage before structured field extraction can execute.',
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'Complete manual extraction or await approved OCR provider commissioning.',
        },
      ],
      structured_data: {
        provider_configured: false,
        approved_provider_id: null,
        extracted_fields: [],
        lineage_verified: false,
      },
    };
  }

  const rawExtracted = Array.isArray(payload.provider_extractions) ? payload.provider_extractions : [];
  const evidenceHashesById = new Map(ctx.evidence.map(e => [e.source_id, e.source_hash]));
  const verifiedFields: Array<{ source_id: string; field_name: string; value: string; confidence: number; lineage_hash: string }> = [];
  let unverifiedCount = 0;

  for (const item of rawExtracted) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      unverifiedCount++;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const lineageHash = typeof rec.source_hash === 'string' ? rec.source_hash : '';
    const sourceId = typeof rec.source_id === 'string' ? rec.source_id : '';
    const fieldName = typeof rec.field_name === 'string' ? rec.field_name : '';
    const value = typeof rec.value === 'string' || typeof rec.value === 'number' ? String(rec.value) : '';
    const confidence = typeof rec.confidence === 'number' && rec.confidence >= 0 && rec.confidence <= 1 ? rec.confidence : 0;

    if (!lineageHash || evidenceHashesById.get(sourceId) !== lineageHash || !fieldName.trim() || !value.trim()) {
      unverifiedCount++;
      continue;
    }
    verifiedFields.push({ source_id: sourceId, field_name: fieldName, value, confidence, lineage_hash: lineageHash });
  }

  return {
    status: unverifiedCount > 0 || verifiedFields.length === 0 ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Matched ${verifiedFields.length} OCR field candidate(s) to selected document evidence; ${unverifiedCount} rejected. Provider provenance requires review.`,
    findings: [
      {
        code: unverifiedCount > 0 ? 'OCR_LINEAGE_MISMATCH_DROPPED' : 'OCR_FIELDS_EXTRACTED_FOR_REVIEW',
        severity: unverifiedCount > 0 ? 'HIGH' : 'INFO',
        summary: `Matched ${verifiedFields.length} field candidate(s) to document evidence; rejected ${unverifiedCount} item(s).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Reviewer must inspect extracted fields against original source documents before verification.',
      },
    ],
    structured_data: {
      provider_configured: true,
      approved_provider_id: ctx.ocrConfig.approved_provider_id,
      lineage_verified: false,
      evidence_binding_verified: unverifiedCount === 0 && verifiedFields.length > 0,
      extracted_fields: verifiedFields,
      rejected_unverified_count: unverifiedCount,
    },
  };
}

/** A08: Document Validation Agent — checks extracted field math, tax year alignment, and source metadata consistency. */
export function runA08DocumentValidation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const fields = (payload.extracted_fields && typeof payload.extracted_fields === 'object'
    ? payload.extracted_fields
    : {}) as Record<string, unknown>;
  const discrepancies: string[] = [];

  const hasAnchor = fields.source_id !== undefined || fields.document_version !== undefined;
  const source = hasAnchor
    ? ctx.evidence.find(item => item.source_id === fields.source_id &&
        item.document_version === fields.document_version)
    : ctx.evidence.length === 1 ? ctx.evidence[0] : undefined;
  if (!source) {
    discrepancies.push(hasAnchor ? 'EXTRACTION_SOURCE_VERSION_MISMATCH' : 'EXTRACTION_SOURCE_REQUIRED');
  }

  const year = fields.tax_year;
  const wages = fields.wages_cents;
  const withholding = fields.federal_withholding_cents;
  if ([year, wages, withholding, fields.box_total_cents, fields.line_items_cents].every(value => value === undefined)) {
    discrepancies.push('NO_VALIDATABLE_EXTRACTION_FIELDS');
  }
  if (year !== undefined) {
    if (typeof year !== 'number' || !Number.isSafeInteger(year)) {
      discrepancies.push('INVALID_EXTRACTED_TAX_YEAR');
    } else if (year !== ctx.scope.tax_year) {
      discrepancies.push(`TAX_YEAR_MISMATCH:extracted=${year},case=${ctx.scope.tax_year}`);
    }
  }
  if (wages !== undefined || withholding !== undefined) {
    if (typeof wages !== 'number' || !Number.isSafeInteger(wages) ||
        typeof withholding !== 'number' || !Number.isSafeInteger(withholding)) {
      discrepancies.push('INVALID_WAGE_WITHHOLDING_INPUT');
    } else if (withholding < 0 || withholding > wages) {
      discrepancies.push('WITHHOLDING_EXCEEDS_WAGES_OR_NEGATIVE');
    }
  }
  if (fields.box_total_cents !== undefined || fields.line_items_cents !== undefined) {
    const total = fields.box_total_cents;
    const items = fields.line_items_cents;
    if (typeof total !== 'number' || !Number.isSafeInteger(total) ||
        !Array.isArray(items) || !items.length || !items.every(Number.isSafeInteger)) {
      discrepancies.push('INVALID_LINE_TOTAL_INPUT');
    } else {
      const sum = items.reduce<bigint>((acc, value) => acc + BigInt(value), 0n);
      if (sum !== BigInt(total)) {
        discrepancies.push(`SUM_MISMATCH:computed=${sum},reported=${total}`);
      }
    }
  }

  return {
    status: discrepancies.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: discrepancies.length
      ? `Document validation detected ${discrepancies.length} discrepancy(ies).`
      : 'Document validation checks passed across extracted metadata.',
    findings: [
      {
        code: discrepancies.length ? 'EXTRACTION_DISCREPANCY_FOUND' : 'EXTRACTION_VALIDATED_ADVISORY',
        severity: discrepancies.length ? 'HIGH' : 'INFO',
        summary: discrepancies.length ? discrepancies.join('; ') : 'The supplied fields passed the applicable checks.',
        evidence_source_ids: source ? [source.source_id] : [],
        recommended_human_action: 'Reviewer must resolve discrepancies against source document before marking verified.',
      },
    ],
    structured_data: {
      discrepancies,
      discrepancy_count: discrepancies.length,
      matched_document: source ? { source_id: source.source_id, document_version: source.document_version } : null,
    },
  };
}

/** A09: Missing Document Agent — compares expected prior-year/organizer documents against verified clean vault docs. */
export function runA09MissingDocument(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const requirements = payload.expected_document_types;
  if (requirements !== undefined && (!Array.isArray(requirements) || requirements.length > 50 ||
      requirements.some(value => typeof value !== 'string' || !value.trim() || value.length > 80))) {
    throw new WorkforceError('A09_INVALID_DOCUMENT_REQUIREMENTS', 400);
  }
  const canonicalType = (value: string): string => {
    const normalized = value.trim().toUpperCase();
    const form = normalized.replace(/^FORM[ _-]+/, '');
    const wageForm = /^W[ _-]*2(?:[ _-]*(G))?$/.exec(form);
    if (wageForm) return wageForm[1] ? 'W2G' : 'W2';
    if (/^SSA[ _-]*1099$/.test(form)) return 'SSA-1099';
    if (/^1095[ _-]*A$/.test(form)) return '1095-A';
    if (form === '1098') return '1098';
    const loanOrTuitionForm = /^1098[ _-]*([ET])$/.exec(form);
    if (loanOrTuitionForm) return `1098-${loanOrTuitionForm[1]}`;
    if (/^SCHEDULE[ _-]+K[ _-]*1$/.test(form)) return 'SCHEDULE K-1';
    if (form === '941') return 'FORM 941';
    const variant = /^1099[ _-]*(NEC|INT|DIV|B|R|MISC|K|G|SA|S)$/.exec(form);
    return variant ? `1099-${variant[1]}` : normalized;
  };
  const expected = [...new Set(strArray(requirements).map(canonicalType))];
  if (expected.length === 0) {
    return {
      status: 'EVIDENCE_REQUIRED',
      summary: 'Document coverage could not be assessed because no expected document types were supplied.',
      findings: [{
        code: 'EXPECTED_DOCUMENT_REQUIREMENTS_MISSING',
        severity: 'WARNING',
        summary: 'No expected document types are available to compare with case evidence.',
        evidence_source_ids: [],
        recommended_human_action: 'Confirm the expected document requirements for this case before assessing coverage.',
      }],
      structured_data: { expected_documents: [], missing_documents: [] },
    };
  }
  const documentCoverage = expected.map(document_type => ({
    document_type,
    evidence_source_ids: ctx.evidence
      .filter(item => item.document_type && canonicalType(item.document_type) === document_type)
      .map(item => item.source_id),
  }));
  const missing = documentCoverage.filter(item => !item.evidence_source_ids.length).map(item => item.document_type);

  const unclassifiedSourceIds = ctx.evidence
    .filter(item => !item.document_type?.trim())
    .map(item => item.source_id);

  return {
    status: missing.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: missing.length
      ? `${missing.length} expected document type(s) are unverified in the selected evidence: ${missing.join(', ')}.`
      : 'All supplied document types are represented in the selected verified evidence.',
    findings: [
      {
        code: missing.length ? 'MISSING_EVIDENCE_IDENTIFIED' : 'EXPECTED_DOCUMENTS_PRESENT',
        severity: missing.length ? 'WARNING' : 'INFO',
        summary: missing.length ? `Unverified in selected evidence: ${missing.join(', ')}.` : 'Selected evidence covers all supplied document types.',
        evidence_source_ids: documentCoverage.flatMap(item => item.evidence_source_ids),
        recommended_human_action: 'Check the complete case record before requesting any documents from the client.',
      },
      ...(unclassifiedSourceIds.length ? [{
        code: 'UNCLASSIFIED_SELECTED_EVIDENCE',
        severity: 'WARNING' as const,
        summary: `${unclassifiedSourceIds.length} selected evidence source(s) have no document type.`,
        evidence_source_ids: unclassifiedSourceIds,
        recommended_human_action: 'Confirm the document types in the case record before relying on coverage.',
      }] : []),
    ],
    structured_data: {
      expected_documents: expected,
      missing_documents: missing,
      document_coverage: documentCoverage,
      coverage_scope: 'SELECTED_VERIFIED_EVIDENCE',
      unclassified_evidence_source_ids: unclassifiedSourceIds,
    },
  };
}

/** A10: Duplicate/Fraud Indicator Agent — delegates to canonical `inspectSelectedDocumentDuplicates` (exact byte-hash only). */
export function runA10DuplicateIndicator(
  ctx: WorkforceAgentContext,
  _payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.evidence.length === 0 || ctx.evidence.length > 10) {
    throw new WorkforceError('AI_DOCUMENT_METADATA_INVALID', 400);
  }
  const rows: EvidenceMetadata[] = ctx.evidence.map(e => ({
    source_id: e.source_id,
    document_record_id: e.document_record_id,
    document_version: e.document_version,
    source_hash: e.source_hash,
    document_status: e.document_status as 'RELEASED' | 'VERIFIED',
    quarantine_status: 'CLEAN',
  }));
  const report = inspectSelectedDocumentDuplicates(rows);
  return {
    status: 'ADVISORY',
    summary: `Exact SHA-256 byte check inspected ${rows.length} document(s): ${report.duplicate_groups.length} duplicate group(s). Fraud not assessed.`,
    findings: [
      {
        code: report.duplicate_groups.length ? 'EXACT_BYTE_DUPLICATE_DETECTED' : 'NO_EXACT_BYTE_DUPLICATE',
        severity: report.duplicate_groups.length ? 'WARNING' : 'INFO',
        summary: report.duplicate_groups.length
          ? `${report.duplicate_groups.length} exact byte-duplicate group(s) detected; equal hashes indicate equal recorded bytes only.`
          : 'No exact byte duplicates detected among selected authorized documents.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Inspect duplicate group in Stage 3; live disposition awaits owner approval of A10 reviewer role.',
      },
    ],
    structured_data: {
      coverage: report.coverage,
      fraud_assessed: false,
      authoritative_mutation: false,
      duplicate_groups: report.duplicate_groups.map(g => ({
        source_hash: g.source_hash,
        document_record_ids: [...g.document_record_ids],
      })),
    },
    authority_citations: ['TaxGuard OV-01 (Narrow Byte-Duplicate Scope)'],
  };
}

/** A11: Evidence Agent — builds deterministic hash-linked evidence chains from verified source documents to case facts. */
export function runA11EvidenceChain(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const facts = payload.case_facts ?? [];
  if (!Array.isArray(facts) || facts.length > 50) {
    throw new WorkforceError('A11_INVALID_CASE_FACTS', 400);
  }
  const sourceById = new Map(ctx.evidence.map(e => [e.source_id, e]));
  const seenFacts = new Set<string>();
  const linkedSources = new Set<string>();
  const chain: Json[] = [];
  const unlinked: string[] = [];
  const stale: string[] = [];

  for (const fact of facts) {
    if (!fact || typeof fact !== 'object' || Array.isArray(fact) ||
        typeof fact.fact_id !== 'string' || !fact.fact_id.trim() || fact.fact_id.length > 128 ||
        typeof fact.source_id !== 'string' || !fact.source_id.trim() ||
        (fact.document_version !== undefined &&
          (!Number.isSafeInteger(fact.document_version) || fact.document_version < 1))) {
      throw new WorkforceError('A11_INVALID_CASE_FACTS', 400);
    }
    const factId = fact.fact_id.trim();
    if (seenFacts.has(factId)) throw new WorkforceError('A11_INVALID_CASE_FACTS', 400);
    seenFacts.add(factId);
    const src = sourceById.get(fact.source_id);
    if (!src || fact.document_version === undefined) {
      unlinked.push(factId);
      continue;
    }
    if (fact.document_version !== src.document_version) {
      stale.push(factId);
      continue;
    }
    const linkHash = sha256Json({ fact_id: factId, source_id: src.source_id, source_hash: src.source_hash, version: src.document_version });
    chain.push({ fact_id: factId, source_id: src.source_id, document_version: src.document_version, link_hash: linkHash });
    linkedSources.add(src.source_id);
  }

  const incomplete = !facts.length || unlinked.length > 0 || stale.length > 0;
  return {
    status: incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: `Constructed ${chain.length} hash-linked evidence chain node(s); ${unlinked.length} missing source links and ${stale.length} stale versions.`,
    findings: [
      {
        code: incomplete ? 'UNLINKED_CASE_FACTS' : 'EVIDENCE_CHAIN_BUILT',
        severity: incomplete ? 'WARNING' : 'INFO',
        summary: incomplete ? 'Supply case facts with exact selected document versions before completing the evidence chain.' : `All ${chain.length} fact(s) linked to verified document versions.`,
        evidence_source_ids: [...linkedSources],
        recommended_human_action: 'Preparer must verify source-to-fact lineage before return assembly.',
      },
    ],
    structured_data: { chain, unlinked_fact_ids: unlinked, stale_fact_ids: stale },
  };
}

export const BATCH_1_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A00', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'SUPERVISOR',
    overview_name: 'Supervisor / Orchestrator Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea', 'operations', 'practice_manager', 'admin', 'super_admin'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'target_agents', 'workflow_stage'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA00SupervisorOrchestrator',
    handler: runA00SupervisorOrchestrator,
  },
  {
    agent_id: 'A01', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'CLIENT_SERVICES',
    overview_name: 'Client Onboarding Agent', workflow_stages: [1, 2],
    allowed_roles: ['accountant', 'operations', 'practice_manager', 'reviewer', 'senior_reviewer'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'DISMISS'],
    authorized_inputs: ['scope', 'profile'], authorized_tools: ['workflow.read', 'database.read'],
    data_classes: ['INTERNAL', 'CLIENT_PII'], output_audience: 'OPERATIONS_STAFF', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA01ClientOnboarding',
    handler: runA01ClientOnboarding,
  },
  {
    agent_id: 'A02', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'CLIENT_SERVICES',
    overview_name: 'Identity Verification Agent', workflow_stages: [1, 2],
    allowed_roles: ['accountant', 'operations', 'reviewer', 'senior_reviewer', 'compliance'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'id_expires_on', 'name_matches_tax_record', 'evidence_source_ids'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL', 'CLIENT_PII'], output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA02IdentityVerification',
    handler: runA02IdentityVerification,
  },
  {
    agent_id: 'A03', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'CLIENT_SERVICES',
    overview_name: 'Engagement Agent', workflow_stages: [1, 2],
    allowed_roles: ['accountant', 'operations', 'practice_manager', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'entity_type', 'states'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'OPERATIONS_STAFF', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA03Engagement',
    handler: runA03Engagement,
  },
  {
    agent_id: 'A04', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'CLIENT_SERVICES',
    overview_name: 'Tax Organizer Agent', workflow_stages: [2, 3],
    allowed_roles: ['accountant', 'operations', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'PREPARER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'DISMISS'],
    authorized_inputs: ['scope', 'answers', 'required_questions'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA04TaxOrganizer',
    handler: runA04TaxOrganizer,
  },
  {
    agent_id: 'A05', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Document Intake Agent', workflow_stages: [3],
    allowed_roles: ['accountant', 'bookkeeper', 'operations', 'reviewer', 'senior_reviewer'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'evidence_source_ids'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA05DocumentIntake',
    handler: runA05DocumentIntake,
  },
  {
    agent_id: 'A06', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Document Classification Agent', workflow_stages: [3, 4],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'evidence_source_ids', 'document_descriptors'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA06DocumentClassification',
    handler: runA06DocumentClassification,
  },
  {
    agent_id: 'A07', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'OCR Extraction Agent', workflow_stages: [3, 4],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'evidence_source_ids', 'provider_extractions'], authorized_tools: ['document.read', 'ocr.extract'],
    data_classes: ['INTERNAL', 'DOCUMENT_CONTENT'], output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA07OcrExtraction',
    handler: runA07OcrExtraction,
  },
  {
    agent_id: 'A08', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Document Validation Agent', workflow_stages: [3, 4],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'evidence_source_ids', 'extracted_fields'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA08DocumentValidation',
    handler: runA08DocumentValidation,
  },
  {
    agent_id: 'A09', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Missing Document Agent', workflow_stages: [3, 4],
    allowed_roles: ['accountant', 'bookkeeper', 'operations', 'reviewer', 'senior_reviewer'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'DISMISS', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'expected_document_types', 'received_document_types', 'evidence_source_ids'], authorized_tools: ['document.read', 'workflow.read'],
    data_classes: ['INTERNAL'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA09MissingDocument',
    handler: runA09MissingDocument,
  },
  {
    agent_id: 'A10', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Duplicate/Fraud Indicator Agent', workflow_stages: [3],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'DISMISS', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'evidence_source_ids'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL'], output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: 'src/server/ai/workforce/a10DuplicateWorkflow.ts', handler_name: 'runA10DuplicateIndicator',
    handler: runA10DuplicateIndicator,
  },
  {
    agent_id: 'A11', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', category: 'DOCUMENT_INTELLIGENCE',
    overview_name: 'Evidence Agent', workflow_stages: [3, 4, 5],
    allowed_roles: ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'PREPARER', permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'evidence_source_ids', 'case_facts'], authorized_tools: ['document.read'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: true, source_path: SRC, handler_name: 'runA11EvidenceChain',
    handler: runA11EvidenceChain,
  },
]);
