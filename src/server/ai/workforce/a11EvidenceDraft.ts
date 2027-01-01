import { WorkforceError, type WorkforceEnvironment, type WorkforceStore, type WorkforceAdvisoryOutput } from './contracts';
import { assertActiveActor, assertCaseScopeMatch, assertKillSwitchClear, assertRoleAllowed,
  assertTenantScope, buildEvidencePins, sha256Json, validateEvidenceSelection, validateScope,
  verifyAuthorizedEvidence } from './authority';
import { dispatchSpecializedAgent } from './dispatcher';

function transientTransportFailure(error: unknown): boolean {
  return error instanceof Error && !(error instanceof WorkforceError) &&
    'code' in error && (error.code === 'ETIMEDOUT' || error.code === 'ECONNRESET');
}

type EvidenceReader = Pick<WorkforceEnvironment, 'verifyActor' | 'loadCase' |
  'isStaffAssigned' | 'getKillSwitches' | 'loadEvidence'>;

// Read-only draft. Caller metadata cannot establish clearance or case assignment.
async function buildDraft(env: EvidenceReader, token: string,
  request: { scope: unknown; evidence_source_ids: unknown; case_facts: unknown;
    expectedEvidenceFingerprint?: string; expectedReviewFingerprint?: string }) {
  const expectedReview = request.expectedReviewFingerprint;
  const expected = request.expectedEvidenceFingerprint;
  const scope = Object.freeze(validateScope(request.scope));
  const selection = request.evidence_source_ids;
  validateEvidenceSelection(selection);
  const ids = Object.freeze([...selection]);
  const facts = structuredClone(request.case_facts);
  async function authorize(requiredTools: readonly string[] = ['loadEvidence']) {
    const actor = await env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);
    assertRoleAllowed(actor, ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea']);
    const record = await env.loadCase(actor.tenant_id, scope);
    assertCaseScopeMatch(record, scope, [2, 3, 4, 5, 6]);
    // Check operation stops before the final assignment check, including on write/readback.
    assertKillSwitchClear(await env.getKillSwitches(actor.tenant_id), 'A11', record.active_stage, requiredTools);
    if (await env.isStaffAssigned(actor, record) !== true) {
      throw new WorkforceError('WORKFORCE_CASE_NOT_ASSIGNED', 403);
    }
    return { actor: { ...actor }, record: { ...record } };
  }

  const { actor, record } = await authorize();
  const originalUid = actor.uid;
  const originalCase = record.case_record_id;
  const originalStage = record.active_stage;
  async function reauthorize(conflictCode: string, requiredTools?: readonly string[]) {
    const fresh = await authorize(requiredTools);
    if (fresh.actor.uid !== originalUid || fresh.actor.role !== actor.role ||
        fresh.record.case_record_id !== originalCase || fresh.record.active_stage !== originalStage ||
        fresh.record.client_uid !== record.client_uid || fresh.record.status !== record.status ||
        fresh.record.reviewer_uid !== record.reviewer_uid ||
        fresh.record.preparer_uid !== record.preparer_uid ||
        fresh.record.engagement_id !== record.engagement_id) {
      throw new WorkforceError(conflictCode, 409);
    }
  }

  let rows: Awaited<ReturnType<EvidenceReader['loadEvidence']>>;
  try {
    rows = await env.loadEvidence(scope.tenant_id, scope, ids);
  } catch (error) {
    // One retry for transient read failures only. Never retry policy denials.
    if (!transientTransportFailure(error)) throw error;
    await new Promise(resolve => setTimeout(resolve, 100));
    await reauthorize('WORKFORCE_RETRY_CONTEXT_CHANGED');
    rows = await env.loadEvidence(scope.tenant_id, scope, ids);
  }
  // Assignment, kill switches and case state can change during either read.
  await reauthorize('WORKFORCE_DRAFT_CONTEXT_CHANGED');
  const evidence = verifyAuthorizedEvidence(ids, rows, scope);
  const snapshot = buildEvidencePins(evidence);
  if (expected !== undefined && expected !== snapshot.fingerprint) {
    throw new WorkforceError('WORKFORCE_EVIDENCE_CHANGED', 409);
  }
  const draft = dispatchSpecializedAgent({
    agentId: 'A11', tenantId: actor.tenant_id, actorUid: actor.uid, actorRole: actor.role,
    clientId: scope.client_id, taxCaseId: scope.tax_case_id, taxYear: scope.tax_year,
    workflowStage: record.active_stage,
    payload: { evidence_source_ids: ids, case_facts: facts, evidence_versions: evidence.map((row, i) => ({ ...row, source_id: ids[i] })) },
  });
  // Bind separate preview and submit requests to the same case and assignments.
  const chain = draft.structuredResult?.chainHash;
  const reviewFingerprint = draft.status === 'REVIEW_REQUIRED' &&
    typeof chain === 'string' && /^[a-f0-9]{64}$/.test(chain)
    ? sha256Json(['A11-review-v2', scope.tenant_id, scope.client_id, scope.tax_case_id, scope.tax_year,
      record.case_record_id, record.engagement_id, record.active_stage, record.status,
      record.client_uid, record.preparer_uid, record.reviewer_uid ?? null, snapshot.fingerprint, chain])
    : null;
  if (expectedReview !== undefined && (!reviewFingerprint || expectedReview !== reviewFingerprint)) {
    throw new WorkforceError('WORKFORCE_REVIEW_CHANGED', 409);
  }
  // Only the assigned preparer may confirm a fully traceable chain.
  // This is a review affordance, never a persisted approval.
  const links = draft.structuredResult?.proposedLinks;
  const reviewBlocker = !reviewFingerprint ? 'INVALID_DRAFT'
    : actor.uid !== record.preparer_uid ? 'PREPARER_REQUIRED'
    : draft.riskLevel !== 'LOW' ? 'EVIDENCE_REQUIRES_CORRECTION'
    : !Array.isArray(facts) || !facts.length || !Array.isArray(links) ||
      links.length !== facts.length || draft.structuredResult?.linkedCount !== facts.length
      ? 'WORKPAPER_LINKS_REQUIRED' : null;
  return { draft, snapshot, reviewFingerprint, reviewBlocker, actor, record, scope, reauthorize };
}

type DraftRequest = Parameters<typeof buildDraft>[2];

export async function dispatchA11EvidenceDraft(env: EvidenceReader, token: string, request: DraftRequest) {
  const { draft, snapshot, reviewFingerprint, reviewBlocker } = await buildDraft(env, token, request);
  return { draft, snapshot, reviewFingerprint, reviewBlocker };
}

// Persist only a review snapshot. No fact values, approval or workflow mutation.
export async function saveA11ReviewSnapshot(env: EvidenceReader, store: Pick<WorkforceStore, 'saveAdvisory' | 'getAdvisory'>,
  token: string, request: DraftRequest & { expectedReviewFingerprint: string }) {
  const expected = request.expectedReviewFingerprint;
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) {
    throw new WorkforceError('WORKFORCE_REVIEW_PIN_REQUIRED', 400);
  }
  const { reauthorize, actor, scope, record, snapshot, draft, reviewFingerprint, reviewBlocker } =
    await buildDraft(env, token, { ...request, expectedReviewFingerprint: expected });
  if (!reviewFingerprint || reviewBlocker) {
    throw new WorkforceError('WORKFORCE_INCOMPLETE_EVIDENCE', 409);
  }
  // Revalidate the exact reviewed context and all required tools immediately before persistence.
  await reauthorize('WORKFORCE_DRAFT_CONTEXT_CHANGED', ['loadEvidence', 'saveAdvisory', 'getAdvisory']);
  const advisory: WorkforceAdvisoryOutput = {
    advisory_id: globalThis.crypto.randomUUID(), job_id: null, agent_id: 'A11', agent_name: 'Evidence Agent',
    batch_id: 'BATCH_1_FOUNDATION_COLLECTION', workflow_stage: record.active_stage, scope,
    status: 'REVIEW_REQUIRED', summary: draft.summary, findings: [],
    structured_data: { review_fingerprint: reviewFingerprint, evidence_count: snapshot.pins.length },
    evidence_pins: snapshot.pins, evidence_fingerprint: snapshot.fingerprint,
    authority_citations: draft.authorityCitations, required_reviewer_role: 'PREPARER',
    permitted_decisions: [], output_audience: 'STAFF_PREPARER', human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false,
    created_at: new Date().toISOString(), requested_by: actor.uid,
  };
  // Capture the expected record before handing it to the adapter. PostgreSQL
  // may normalize timestamp offsets and JSON key order during a round trip.
  const digest = (row: WorkforceAdvisoryOutput) =>
    sha256Json({ ...row, created_at: Date.parse(row.created_at) });
  const expectedDigest = digest(advisory);
  const advisoryId = advisory.advisory_id;
  try {
    const saved = await store.saveAdvisory(advisory);
    if (!saved || digest(saved) !== expectedDigest) {
      throw new WorkforceError('WORKFORCE_SNAPSHOT_MISMATCH', 500);
    }
  } catch (error) {
    // A lost acknowledgement can follow a committed insert. Never replay the write.
    if (!transientTransportFailure(error)) throw error;
  }
  async function authorizeReadback() {
    await reauthorize('WORKFORCE_DRAFT_CONTEXT_CHANGED', ['loadEvidence', 'getAdvisory']);
  }
  await authorizeReadback();
  let stored: Awaited<ReturnType<typeof store.getAdvisory>>;
  try {
    stored = await store.getAdvisory(scope.tenant_id, advisoryId);
  } catch (error) {
    if (!transientTransportFailure(error)) throw error;
    await new Promise(resolve => setTimeout(resolve, 100));
    await authorizeReadback();
    stored = await store.getAdvisory(scope.tenant_id, advisoryId);
  }
  await authorizeReadback();
  if (!stored || digest(stored) !== expectedDigest) {
    throw new WorkforceError('WORKFORCE_SNAPSHOT_READBACK_FAILED', 500);
  }
  return { advisoryId, reviewFingerprint };
}

function parseA11Request(sessionTenant: unknown, body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['scope', 'evidence_source_ids', 'case_facts', 'expectedReviewFingerprint'].includes(key))) {
    throw new WorkforceError('WORKFORCE_INVALID_PREVIEW', 400);
  }
  const input = body as DraftRequest;
  const scope = validateScope(input.scope);
  if (scope.tenant_id !== sessionTenant) throw new WorkforceError('WORKFORCE_TENANT_MISMATCH', 403);
  const pin = input.expectedReviewFingerprint;
  if (pin !== undefined && (typeof pin !== 'string' || !/^[a-f0-9]{64}$/.test(pin))) {
    throw new WorkforceError('WORKFORCE_INVALID_PREVIEW', 400);
  }
  return {
    scope, case_facts: input.case_facts, evidence_source_ids: input.evidence_source_ids,
    expectedReviewFingerprint: pin,
  };
}

export async function submitA11Snapshot(env: EvidenceReader, store: Parameters<typeof saveA11ReviewSnapshot>[1],
  token: string, sessionTenant: unknown, body: unknown) {
  const input = parseA11Request(sessionTenant, body);
  const pin = input.expectedReviewFingerprint;
  if (!pin) throw new WorkforceError('WORKFORCE_REVIEW_PIN_REQUIRED', 400);
  const receipt = await saveA11ReviewSnapshot(env, store, token, { ...input, expectedReviewFingerprint: pin });
  return { ...receipt, human_review_required: true, authoritative_mutation: false, external_submission_allowed: false };
}

export async function previewA11Evidence(env: EvidenceReader, token: string,
  sessionTenant: unknown, body: unknown) {
  const { draft, reviewFingerprint, reviewBlocker } = await dispatchA11EvidenceDraft(env, token,
    parseA11Request(sessionTenant, body));
  if (!reviewFingerprint) throw new WorkforceError('WORKFORCE_INVALID_CASE_FACTS', 400);
  return {
    reviewFingerprint, reviewBlocker, summary: draft.summary, findings: draft.findings,
    linkedCount: draft.structuredResult?.linkedCount,
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
  };
}
