import { validA10Principal } from '../shared/a10ReviewHistory';
import { sameA10Instant } from '../shared/a10ReviewTime';
import { matchesA10RequestId, type ClientWorkforceDecision, uniqueA10ReviewHistory, shouldRecheckA10Decision, AiWorkforceRequestError, matchesA10DecisionReceipt, verifiedA10ReviewSnapshot, type ClientA10InspectionItem, a10DraftKey, createA10DecisionRequests, matchesA10Completion, a10SubmissionError, type ClientA10JobRecord, verifiedA10Groups, type ClientWorkforceAdvisory } from '../services/aiWorkforceService';
import { it } from 'vitest';
import { deepStrictEqual, strictEqual, rejects } from 'node:assert';
import { handleA10EvidenceReadFailure, a10DecisionId, a10CoverageCounts, validA10CoverageCounts, a10Presentation, validA10DecisionTime, persistA10Decision, verifyA10DecisionEvidence } from '../server/ai/workforce/a10DuplicateWorkflow';
import { WorkforceError, type WorkforceHumanDecisionRecord } from '../server/ai/workforce/contracts';

const record = { recorded_at: '2026-01-01T00:00:00Z', bound_evidence_versions: [] as never[], tenant_id: 'tenant', advisory_id: 'advisory', reviewer_uid: 'reviewer',
  decision_id: 'id', decision: 'ESCALATE', rationale: 'Review these records',
  client_id: 'client', tax_case_id: 'case', tax_year: 2026, agent_id: 'A10', reviewer_role: 'reviewer',
  synthetic_staging_gate_used: true, authoritative_mutation: false,
  bound_evidence_fingerprint: 'a'.repeat(64) } as WorkforceHumanDecisionRecord;

for (const field of ['reviewer_uid', 'recorded_at', 'rationale'] as const) {
  it('retains the initial A10 receipt when history reuses its buffer - ' + field, async () => {
    const buffer = { ...record, [field]: field === 'recorded_at' ? '2026-01-01T00:00:01Z' : 'other' };
    let writes = 0;
    let reads = 0;
    await rejects(persistA10Decision({
      async listAdvisoryDecisions() {
        if (++reads === 1) return [];
        Object.assign(buffer, record);
        return [buffer];
      },
      async recordDecisionAtomic() { writes++; return buffer; },
    }, record), { code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    strictEqual(writes, 1);
    strictEqual(reads, 2);
  });
}

for (const change of ['removed', 'replaced', 'added']) {
  it('refuses history changed during A10 reauthorization - ' + change, async () => {
    const rows = change === 'added' ? [] : [{ ...record }];
    let writes = 0;
    await rejects(persistA10Decision({
      async listAdvisoryDecisions() { return rows; },
      async recordDecisionAtomic() { writes++; return record; },
    }, record, async () => {
      if (change === 'removed') rows.pop();
      if (change === 'added') rows.push({ ...record });
      if (change === 'replaced') Object.assign(rows[0], { reviewer_uid: 'other' });
    }), { code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    strictEqual(writes, 0);
  });
}

for (const mode of ['insert', 'replay', 'conflict']) {
  it('rechecks reviewer access after the history read for ' + mode, async () => {
    let writes = 0;
    let reads = 0;
    let checks = 0;
    const store = {
      async listAdvisoryDecisions() {
        reads++;
        return mode === 'replay' || reads > 1 ? [record] : [];
      },
      async recordDecisionAtomic() {
        writes++;
        if (mode === 'conflict') throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
        return record;
      },
    };
    await rejects(persistA10Decision(store, record, async () => {
      checks++;
      strictEqual(checks, reads);
      if (mode !== 'conflict' || reads > 1) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }), { code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    strictEqual(checks, mode === 'conflict' ? 2 : 1);
    strictEqual(writes, mode === 'conflict' ? 1 : 0);
  });
}

for (const mode of ['insert', 'replay', 'conflict']) {
  it('rejects evidence removed during the history read for ' + mode, async () => {
    let reads = 0;
    let writes = 0;
    const store = {
      async listAdvisoryDecisions() {
        reads++;
        return mode === 'replay' || reads > 1 ? [record] : [];
      },
      async recordDecisionAtomic() {
        writes++;
        throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
      },
    };
    const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 } as Parameters<typeof verifyA10DecisionEvidence>[1];
    const pins = [{ source_id: 'aaaaaaaa-0000-4000-8000-000000000001' }] as unknown as Parameters<typeof verifyA10DecisionEvidence>[2];
    await rejects(persistA10Decision(store, record, async () => {
      if (mode === 'conflict' && reads === 1) return;
      await verifyA10DecisionEvidence({
        async loadEvidence(tenant, selectedScope, ids) {
          strictEqual(tenant, 'tenant');
          deepStrictEqual(selectedScope, scope);
          strictEqual(ids[0], 'aaaaaaaa-0000-4000-8000-000000000001');
          return [];
        },
      }, scope, pins);
    }), { code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    strictEqual(reads, mode === 'conflict' ? 2 : 1);
    strictEqual(writes, mode === 'conflict' ? 1 : 0);
  });
}

for (const mode of ['ack', 'lost', 'offline', 'denied', 'revoked']) {
  it('bounds A10 confirmation retries after ' + mode, async () => {
    let reads = 0;
    let writes = 0;
    let checks = 0;
    const result = persistA10Decision({
      async listAdvisoryDecisions() {
        if (++reads === 1) return [];
        if (mode === 'denied') throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
        if (reads === 2 || mode === 'offline') {
          throw Object.assign(new Error('history unavailable'), {
            code: mode === 'lost' ? 'ETIMEDOUT' : 'ECONNRESET',
          });
        }
        return [record];
      },
      async recordDecisionAtomic() {
        writes++;
        if (mode === 'lost') throw new Error('lost acknowledgement');
        return record;
      },
    }, record, async () => {
      if (++checks === 2 && mode === 'revoked') throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    });
    if (mode === 'ack' || mode === 'lost') {
      strictEqual((await result).replay, mode === 'lost');
      strictEqual(checks, 3);
    } else {
      await rejects(result, mode === 'offline' ? { status: 503 } : { status: 403 });
    }
    strictEqual(reads, mode === 'denied' || mode === 'revoked' ? 2 : 3);
    strictEqual(writes, 1);
  });
}

for (const code of ['40001', '40P01', '42501', '23505']) {
  it('limits A10 SQL transaction recovery to transient confirmation failures - ' + code, async () => {
    let reads = 0;
    let writes = 0;
    let checks = 0;
    const result = persistA10Decision({
      async listAdvisoryDecisions() {
        if (++reads === 1) return [];
        if (reads === 2) throw Object.assign(new Error('transaction failed'), { code });
        return [record];
      },
      async recordDecisionAtomic() {
        writes++;
        if (code === '40P01') throw new Error('lost acknowledgement');
        return record;
      },
    }, record, async () => { checks++; });
    if (code === '40001' || code === '40P01') {
      strictEqual((await result).replay, code === '40P01');
      strictEqual(reads, 3);
      strictEqual(checks, 3);
    } else {
      await rejects(result, { code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
      strictEqual(reads, 2);
    }
    strictEqual(writes, 1);
  });
}

for (const outcome of ['committed', 'missing', 'different', 'revoked']) {
  it('reconciles a lost A10 write acknowledgement when ' + outcome, async () => {
    let reads = 0;
    let writes = 0;
    let checks = 0;
    const result = persistA10Decision({
      async listAdvisoryDecisions() {
        if (++reads === 1 || outcome === 'missing') return [];
        return outcome === 'different' ? [{ ...record, reviewer_uid: 'other' }] : [record];
      },
      async recordDecisionAtomic() {
        writes++;
        throw new Error('connection lost');
      },
    }, record, async () => {
      if (++checks === 2 && outcome === 'revoked') throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    });
    if (outcome === 'committed') {
      const receipt = await result;
      deepStrictEqual(receipt.recorded, record);
      strictEqual(receipt.recorded === record, false);
      strictEqual(receipt.replay, true);
    } else {
      await rejects(result, { code: outcome === 'missing' ? 'WORKFORCE_DECISION_UNCONFIRMED'
        : outcome === 'different' ? 'CONCURRENT_DECISION_CONFLICT' : 'WORKFORCE_AUTHORITY_CHANGED' });
    }
    strictEqual(checks, 2);
    strictEqual(reads, 2);
    strictEqual(writes, 1);
  });
}

for (const mode of ['confirmed', 'missing', 'changed', 'duplicate', 'revoked']) {
  it('confirms an acknowledged A10 write against history: ' + mode, async () => {
    const saved = { ...record, bound_evidence_versions: [], recorded_at: '2026-01-01T00:00:00Z' };
    let reads = 0;
    let writes = 0;
    const result = persistA10Decision({
      async listAdvisoryDecisions() {
        if (++reads === 1 || mode === 'missing') return [];
        if (mode === 'duplicate') return [saved, saved];
        return [{ ...saved, recorded_at: '2026-01-01T00:00:00.000Z',
          client_id: mode === 'changed' ? 'other' : saved.client_id }];
      },
      async recordDecisionAtomic() {
        writes++;
        return saved;
      },
    }, saved, async () => {
      if (reads === 2 && mode === 'revoked') throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    });
    if (mode === 'confirmed') strictEqual((await result).replay, false);
    else await rejects(result, { code: mode === 'revoked' ? 'WORKFORCE_AUTHORITY_CHANGED'
      : mode === 'duplicate' ? 'WORKFORCE_DECISION_HISTORY_CONFLICT' : 'WORKFORCE_DECISION_UNCONFIRMED' });
    strictEqual(reads, 2);
    strictEqual(writes, 1);
  });
}

it('orders PostgreSQL review timestamps within one millisecond across offsets', () => {
  const created = '2026-12-16T09:30:00.123456+08:00';
  strictEqual(validA10DecisionTime(created, '2026-12-16T01:30:00.123455Z'), false);
  strictEqual(validA10DecisionTime(created, '2026-12-16T01:30:00.123456Z'), true);
  strictEqual(validA10DecisionTime(created, '2026-12-16T01:30:00.123457Z'), true);
});

it('rejects invalid calendar dates and ambiguous audit timestamps', () => {
  for (const invalid of ['2026-02-29T00:00:00Z', '2026-01-01T00:00:00', '2026-01-01', '2026-01-01T24:00:00Z']) {
    strictEqual(validA10DecisionTime(invalid, invalid), false);
  }
});

for (const duplicate of [false, true]) {
  it('counts distinct records while retaining every selected source, duplicate=' + duplicate, () => {
    const hash = 'a'.repeat(64);
    const pins = ['abc', 'ABC', ...(duplicate ? ['def'] : [])].map((id, index) => ({
      source_id: String(index), document_record_id: id, document_version: 1, source_hash: hash,
    }));
    const groups = duplicate ? [{ source_hash: hash, document_record_ids: ['abc', 'def'] }] : [];
    const current = a10Presentation(pins, groups);
    strictEqual(current.summary.includes((duplicate ? 2 : 1) + ' distinct authorized document record(s)'), true);
    strictEqual(current.findings[0].evidence_source_ids.join(), pins.map(p => p.source_id).join());
    const old = `Advisory: ${groups.length} exact byte-duplicate ${duplicate ? 'group(s)' : 'groups'} found among ${pins.length} selected authorized document(s). Fraud is not assessed; human review required.`;
    strictEqual(a10Presentation(pins, groups, old).summary, old);
    strictEqual(a10Presentation(pins, groups, old + '!').summary, current.summary);
  });
}

it('counts every distinct document in matched groups and excludes aliases and singletons', () => {
  const pins = ['abc', 'ABC', 'def', 'ghi', 'jkl', 'mno'].map((id, i) => ({
    source_id: String(i), document_record_id: id, document_version: 1,
    source_hash: 'aaabbc'[i].repeat(64),
  }));
  const counts = a10CoverageCounts(pins);
  strictEqual(counts.selected_source_count, 6);
  strictEqual(counts.distinct_document_count, 5);
  strictEqual(counts.duplicate_document_count, 4);
  strictEqual(validA10CoverageCounts(counts, [...pins].reverse()), true);
  strictEqual(validA10CoverageCounts({}, pins), true);
  strictEqual(validA10CoverageCounts({ selected_source_count: 6 }, pins), false);
  strictEqual(validA10CoverageCounts({ ...counts, duplicate_document_count: 5 }, pins), false);
});

it('checks reviewer coverage against pinned documents before displaying duplicate findings', () => {
  const id = (n: number) => '00000000-0000-4000-8000-00000000000' + n;
  const hash = 'a'.repeat(64);
  const data = { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
    authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
    duplicate_group_count: 1, duplicate_groups: [{ source_hash: hash, document_record_ids: [id(1), id(2)] }] };
  const report = { requested_by: 'staff', agent_id: 'A10', status: 'ADVISORY', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER', workflow_stage: 3, human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false, structured_data: data,
    evidence_pins: [1, 1, 2].map((n, i) => ({ source_id: id(i + 4), document_record_id: id(n),
      document_version: 1, source_hash: hash })) } as unknown as ClientWorkforceAdvisory;
  strictEqual(verifiedA10Groups(report)?.[0].length, 2);
  for (const change of [{ batch_id: 'OTHER' }, { output_audience: 'CLIENT' },
    { output_audience: '' }, { requested_by: ' staff' }]) {
    strictEqual(verifiedA10Groups({ ...report, ...change }), null);
  }
  const counts = a10CoverageCounts(report.evidence_pins);
  const check = (fields: Record<string, unknown>) => verifiedA10Groups({ ...report, structured_data: { ...data, ...fields } });
  strictEqual(check(counts)?.length, 1);
  strictEqual(check({ selected_source_count: 3 }), null);
  for (const key of Object.keys(counts)) strictEqual(check({ ...counts, [key]: 9 }), null);
});

it('requires the exact stored A10 receipt instant across timezone formats', () => {
  const saved = '2026-12-16T13:34:00.123456+08:00';
  strictEqual(sameA10Instant(saved, '2026-12-16T05:34:00.123456Z'), true);
  strictEqual(sameA10Instant(saved, '2026-12-16T05:34:00.123457Z'), false);
  strictEqual(sameA10Instant(saved, '2026-12-16T05:34:00.123Z'), false);
  strictEqual(sameA10Instant('invalid', 'invalid'), false);
});

it('binds A10 completion to a recoverable submission and precise creation instant', () => {
  const job: ClientA10JobRecord = {
    agent_id: 'A10', workflow_stage: 3, tenant_id: 'tenant', client_id: 'client',
    tax_case_id: 'case', tax_year: 2025, job_id: 'job', idempotency_key: 'key',
    status: 'QUEUED', advisory_id: null, error_code: null, created_at: '2026-12-16T06:00:00.123456Z',
  };
  const done = { ...job, status: 'COMPLETED', advisory_id: 'result', created_at: '2026-12-16T14:00:00.123456+08:00' };
  strictEqual(matchesA10Completion(job, done, false), true);
  const outage = { ...job, error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE' };
  strictEqual(a10SubmissionError(outage, true), 'A10_PROCESSING_UNCONFIRMED');
  for (const status of ['QUEUED', 'PROCESSING']) {
    strictEqual(matchesA10Completion({ ...outage, status }, done, true), true);
    for (const error_code of ['WORKFORCE_AUTHORITY_CHANGED', 'STALE_EVIDENCE_CONFLICT', '', 'UNKNOWN']) {
      strictEqual(matchesA10Completion({ ...job, status, error_code }, done, true), false);
    }
  }
  strictEqual(matchesA10Completion({ ...job, status: 'PROCESSING' }, done, true), true);
  strictEqual(matchesA10Completion(done, done, true), true);
  strictEqual(matchesA10Completion(done, done, false), false);
  strictEqual(matchesA10Completion(job, { ...done, created_at: '2026-12-16T06:00:00.123457Z' }, false), false);
  strictEqual(a10SubmissionError({ ...job, created_at: '2026-02-29T06:00:00Z' }, true), 'A10_PROCESSING_UNCONFIRMED');
  for (const status of ['DENIED', 'STALE', 'FAILED', 'UNKNOWN']) {
    strictEqual(matchesA10Completion({ ...job, status }, done, true), false);
  }
  for (const field of ['tenant_id', 'client_id', 'tax_case_id', 'idempotency_key', 'job_id']) {
    strictEqual(matchesA10Completion(job, { ...done, [field]: 'other' }, false), false);
  }
});

it('isolates A10 draft text and retry identities across review snapshots', () => {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
  const pins = ['a', 'b'].map(source_id => ({ source_id, document_record_id: source_id,
    document_version: 1, source_hash: 'a'.repeat(64) }));
  const review = { advisory_id: 'adv', job_id: 'job', evidence_fingerprint: 'f'.repeat(64),
    requested_by: 'requester', permitted_decisions: [], required_reviewer_role: 'reviewer', scope, evidence_pins: pins };
  let sequence = 0;
  const requests = createA10DecisionRequests(() => String(++sequence));
  const key = a10DraftKey(review);
  const retry = (snapshot: string) => requests.requestId('adv', snapshot, 'ESCALATE', 'Check documents');
  const first = retry(key);
  strictEqual(retry(a10DraftKey({ ...review, evidence_pins: [...pins].reverse() })), first);
  for (const change of [
    ...Object.keys(scope).map(field => ({ scope: { ...scope, [field]: field === 'tax_year' ? 2026 : 'other' } })),
    { required_reviewer_role: 'other' },
    { evidence_pins: pins.map(pin => ({ ...pin, document_version: 2 })) },
  ]) {
    const changed = a10DraftKey({ ...review, ...change });
    strictEqual(changed === key, false);
    strictEqual(retry(changed) === first, false);
  }
});

it('requires the original A10 advisory on both confirmed and recovered reviews', () => {
  const advisory = {
    agent_id: 'A10', workflow_stage: 3, status: 'ADVISORY', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER', job_id: 'job', advisory_id: 'adv',
    scope: { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 },
    requested_by: 'staff', created_at: '2026-12-18T00:00:00Z', required_reviewer_role: 'PENDING_OWNER_APPROVAL',
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
    evidence_fingerprint: 'a'.repeat(64), evidence_pins: [{
      source_id: '00000000-0000-4000-8000-000000000001', document_record_id: '00000000-0000-4000-8000-000000000002',
      source_hash: 'b'.repeat(64), document_version: 1,
    }],
    structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
      authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
      duplicate_group_count: 0, duplicate_groups: [] },
  } as unknown as ClientWorkforceAdvisory;
  advisory.permitted_decisions = ['ESCALATE', 'DISMISS'];
  const item = { advisory, stale_evidence: false, stale_reason: null, live_decision_available: false,
    live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT',
    decisions: [{ ...advisory.scope, agent_id: 'A10', decision: 'ESCALATE', rationale: 'Check documents',
      authoritative_mutation: false, bound_evidence_fingerprint: advisory.evidence_fingerprint,
      bound_evidence_versions: advisory.evidence_pins,
      advisory_id: 'adv', decision_id: 'decision', reviewer_uid: 'reviewer', reviewer_role: 'reviewer',
      synthetic_staging_gate_used: true, recorded_at: '2026-12-18T00:01:00Z' }] } as unknown as ClientA10InspectionItem;
  const original = item.decisions[0]!;
  for (const change of [{ decision: 'DISMISS' }, { rationale: 'Different explanation' },
    { tenant_id: 'other' }, { bound_evidence_versions: [] }, { reviewer_uid: 'staff' }]) {
    const altered = { ...original, ...change };
    strictEqual(verifiedA10ReviewSnapshot([item], advisory, altered), undefined);
    strictEqual(verifiedA10ReviewSnapshot([{ ...item, decisions: [altered] }], advisory, original), undefined);
  }
  for (const receipt of [undefined, item.decisions[0]]) {
    strictEqual(verifiedA10ReviewSnapshot([item], advisory, receipt), item.decisions[0]);
    const reordered = { ...advisory, permitted_decisions: ['DISMISS', 'ESCALATE'] };
    strictEqual(verifiedA10ReviewSnapshot([item], reordered, receipt), original);
    for (const permitted_decisions of [['ESCALATE'], ['ESCALATE', 'DISMISS', 'ACKNOWLEDGE'],
      ['ESCALATE', 'ESCALATE'], ['ESCALATE', 'DELETE']]) {
      const changed = { ...advisory, permitted_decisions };
      strictEqual(verifiedA10ReviewSnapshot([{ ...item, advisory: changed }], advisory, receipt), undefined);
      if (permitted_decisions[1] !== 'DISMISS' && permitted_decisions.length > 1)
        strictEqual(verifiedA10ReviewSnapshot([{ ...item, advisory: changed }], changed, receipt), undefined);
    }
    for (const change of [{ job_id: 'other' }, { requested_by: 'other' }, { required_reviewer_role: 'other' },
      { scope: { ...advisory.scope, tenant_id: 'other' } }, { evidence_fingerprint: 'c'.repeat(64) }]) {
      strictEqual(verifiedA10ReviewSnapshot([item], { ...advisory, ...change }, receipt), undefined);
    }
    strictEqual(verifiedA10ReviewSnapshot([item, item], advisory, receipt), undefined);
  }
});

it('rejects a matching receipt paired with a foreign advisory or unsupported disposition', () => {
  const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
  const pins = [{ source_id: '00000000-0000-4000-8000-000000000001',
    document_record_id: '00000000-0000-4000-8000-000000000002', document_version: 1, source_hash: 'b'.repeat(64) }];
  const advisory = { scope, agent_id: 'A10', workflow_stage: 3, advisory_id: 'adv', requested_by: 'staff',
    status: 'ADVISORY', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER',
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
    structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
      authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
      duplicate_groups: [], duplicate_group_count: 0 },
    created_at: '2026-12-18T00:00:00Z', required_reviewer_role: 'PENDING_OWNER_APPROVAL',
    evidence_fingerprint: 'a'.repeat(64), evidence_pins: pins, permitted_decisions: ['ESCALATE'] } as unknown as ClientWorkforceAdvisory;
  const expected = { ...scope, advisory, advisory_id: 'adv', decision: 'ESCALATE', evidence_fingerprint: advisory.evidence_fingerprint };
  const receipt = { ...scope, advisory_id: 'adv', decision: 'ESCALATE', reviewer_uid: 'reviewer',
    reviewer_role: 'reviewer', decision_id: 'decision', recorded_at: '2026-12-18T00:01:00Z',
    rationale: 'Check documents', synthetic_staging_gate_used: true, authoritative_mutation: false,
    agent_id: 'A10', bound_evidence_versions: pins, bound_evidence_fingerprint: advisory.evidence_fingerprint };
  strictEqual(matchesA10DecisionReceipt(receipt, expected), true);
  for (const change of [{ output_audience: 'CLIENT' }, { human_review_required: false },
    { external_submission_allowed: true }, { authoritative_mutation: true },
    { structured_data: { ...advisory.structured_data, duplicate_group_count: 1 } }]) {
    strictEqual(matchesA10DecisionReceipt(receipt, { ...expected, advisory: { ...advisory, ...change } as unknown as ClientWorkforceAdvisory }), false);
  }
  strictEqual(matchesA10DecisionReceipt({ ...receipt, rationale: 'a'.repeat(2000) }, expected), true);
  strictEqual(matchesA10DecisionReceipt({ ...receipt, rationale: 'a'.repeat(2001) }, expected), false);
  for (const key of Object.keys(scope)) {
    const changed = { ...advisory, scope: { ...scope, [key]: key === 'tax_year' ? 2026 : 'other' } };
    strictEqual(matchesA10DecisionReceipt(receipt, { ...expected, advisory: changed }), false);
  }
  strictEqual(matchesA10DecisionReceipt({ ...receipt, decision: 'DELETE' }, { ...expected, decision: 'DELETE',
    advisory: { ...advisory, permitted_decisions: ['DELETE'] } }), false);
});

it('permits read-only A10 recovery after uncertain writes and stops on denial', () => {
  const check = (status: number, code: string) =>
    shouldRecheckA10Decision(new AiWorkforceRequestError(status, code), 'a10-dec-test');
  strictEqual(check(503, 'WORKFORCE_EVIDENCE_UNAVAILABLE'), true);
  strictEqual(check(408, 'TIMEOUT'), true);
  strictEqual(check(409, 'CONCURRENT_DECISION_CONFLICT'), true);
  strictEqual(check(409, 'STALE_EVIDENCE_CONFLICT'), false);
  strictEqual(check(403, 'WORKFORCE_DECISION_UNCONFIRMED'), false);
  strictEqual(check(401, 'UNAUTHORIZED'), false);
  strictEqual(check(400, 'INVALID_INPUT'), false);
  strictEqual(shouldRecheckA10Decision(new Error('lost response'), ''), false);
  strictEqual(shouldRecheckA10Decision(new Error('lost response'), 'a10-dec-test'), true);
});

it('rejects ambiguous A10 history before displaying drafts or confirming retries', () => {
  const row = (advisory_id: string, job_id: string | null, decision_id?: string) => ({
    advisory: { advisory_id, job_id }, decisions: decision_id ? [{ decision_id }] : [],
  }) as unknown as ClientA10InspectionItem;
  const first = row('adv-a', 'job-a', 'dec-a');
  strictEqual(uniqueA10ReviewHistory([]), true);
  strictEqual(uniqueA10ReviewHistory([first, row('adv-b', null), row('adv-c', null)]), true);
  strictEqual(uniqueA10ReviewHistory([first, row('ADV-A', 'job-b')]), false);
  strictEqual(uniqueA10ReviewHistory([first, row('adv-b', 'JOB-A')]), false);
  strictEqual(uniqueA10ReviewHistory([first, row('adv-b', 'job-b', 'DEC-A')]), false);
  strictEqual(uniqueA10ReviewHistory([row('adv-b', ' ')]), false);
  strictEqual(uniqueA10ReviewHistory(undefined), false);
});

for (const change of [
  { client_id: 'different' }, { tax_case_id: 'different' }, { tax_year: 2024 },
  { reviewer_role: 'different' }, { authoritative_mutation: true },
  { synthetic_staging_gate_used: true }, { bound_evidence_versions: [] },
]) {
  it('rejects A10 replay with changed ' + Object.keys(change)[0], async () => {
    const request = { ...record, client_id: 'client', tax_case_id: 'case', tax_year: 2025,
      authoritative_mutation: false, synthetic_staging_gate_used: false,
      bound_evidence_versions: [{ source_id: 'source', document_record_id: 'doc',
        document_version: 1, source_hash: 'b'.repeat(64) }],
    } as unknown as WorkforceHumanDecisionRecord;
    let writes = 0;
    await rejects(persistA10Decision({
      async listAdvisoryDecisions() {
        return [{ ...request, ...change } as unknown as WorkforceHumanDecisionRecord];
      },
      async recordDecisionAtomic() { writes++; return request; },
    }, request), { code: 'CONCURRENT_DECISION_CONFLICT' });
    strictEqual(writes, 0);
  });
}

for (const mode of ['existing', 'acknowledged', 'lost']) {
  it('refuses an invalid durable decision timestamp after ' + mode, async () => {
    const invalid = { ...record, recorded_at: '2026-02-29T12:00:00Z' };
    let reads = 0;
    let writes = 0;
    await rejects(persistA10Decision({
      async listAdvisoryDecisions() {
        reads++;
        return mode === 'existing' || reads > 1 ? [invalid] : [];
      },
      async recordDecisionAtomic() {
        writes++;
        if (mode === 'lost') throw new Error('lost acknowledgement');
        return invalid;
      },
    }, record), { code: 'WORKFORCE_DECISION_UNCONFIRMED' });
    strictEqual(writes, mode === 'existing' ? 0 : 1);
    strictEqual(reads, mode === 'existing' ? 1 : 2);
  });
}

it('preserves exact A10 principal identifiers and rejects invisible identity changes', () => {
  strictEqual(validA10Principal('staff-42'), true);
  strictEqual(validA10Principal('user@example.org'), true);
  for (const value of [undefined, null, 42, '', ' staff', 'staff ', 'sta\u0000ff', 'sta\u200bff', '\u202estaff']) {
    strictEqual(validA10Principal(value), false);
  }
});

it('binds A10 retry IDs to stable tenant, agent and reviewer identities', async () => {
  const advisory = '00000000-0000-4000-8000-000000000001';
  const check = (request: string) => {
    const receipt = { tenant_id: 'tenant', advisory_id: advisory, agent_id: 'A10', reviewer_uid: 'staff',
      decision_id: a10DecisionId('tenant', advisory, 'staff', request) } as ClientWorkforceDecision;
    return { receipt, verify: () => matchesA10RequestId('tenant', advisory, request, receipt) };
  };
  const valid = check('a10-dec-test');
  strictEqual(await valid.verify(), true);
  for (const patch of [{ tenant_id: 'other' }, { agent_id: 'A11' }, { reviewer_uid: 'other' }]) {
    const attempt = check('a10-dec-test');
    Object.assign(attempt.receipt, patch);
    strictEqual(await attempt.verify(), false);
  }
  for (const request of [' ', 'x'.repeat(129)]) strictEqual(await check(request).verify(), false);
  const pending = valid.verify();
  valid.receipt.reviewer_uid = 'other';
  strictEqual(await pending, false);
});

it('recovers an unacknowledged A10 request after editing and restoring the decision', () => {
  let sequence = 0;
  const requests = createA10DecisionRequests(() => String(++sequence));
  const retry = (text: string, action = 'ESCALATE', snapshot = 'current') =>
    requests.requestId('adv', snapshot, action, text);
  const first = retry('Check documents');
  strictEqual(retry('Check other documents') === first, false);
  strictEqual(retry('Check documents', 'DISMISS') === first, false);
  strictEqual(retry('  Check documents  '), first);
  strictEqual(sequence, 3);
  retry('Check documents', 'ESCALATE', 'changed');
  const restored = retry('Check documents');
  strictEqual(restored === first, false);
  requests.clear('adv');
  strictEqual(retry('Check documents') === restored, false);
});

it('evicts the least recently used A10 attempt without displacing an active retry', () => {
  let sequence = 0;
  const requests = createA10DecisionRequests(() => String(++sequence));
  const retry = (index: number) => requests.requestId('adv', 'snapshot', 'ESCALATE', 'Review item ' + index);
  const ids = Array.from({ length: 8 }, (_, index) => retry(index));
  strictEqual(retry(0), ids[0]);
  retry(8);
  strictEqual(retry(0), ids[0]);
  strictEqual(retry(1) === ids[1], false);
});

it('rejects invalid A10 review selections before loading tenant evidence', async () => {
  const source = 'aaaaaaaa-0000-4000-8000-000000000001';
  const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
  let reads = 0;
  for (const ids of [[], ['invalid'], [source, source.toUpperCase()],
    Array.from({ length: 11 }, (_, i) => source.slice(0, -2) + String(i).padStart(2, '0'))]) {
    const pins = ids.map(source_id => ({ source_id, document_record_id: source,
      document_version: 1, source_hash: 'a'.repeat(64) }));
    await rejects(verifyA10DecisionEvidence({
      async loadEvidence() { reads++; return []; },
    }, scope, pins), { code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    strictEqual(reads, 0);
  }
});

it('refuses malformed or contradictory document pins before tenant lookup', async () => {
  const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
  const pin = { source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
    document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
    document_version: 1, source_hash: 'a'.repeat(64) };
  const alias = { ...pin, source_id: 'cccccccc-0000-4000-8000-000000000003',
    document_record_id: pin.document_record_id.toUpperCase() };
  let reads = 0;
  for (const pins of [[{ ...pin, document_version: 0 }], [{ ...pin, source_hash: 'bad' }],
    [{ ...pin, document_record_id: 'bad' }], [pin, { ...alias, document_version: 2 }],
    [pin, { ...alias, source_hash: 'b'.repeat(64) }]]) {
    await rejects(verifyA10DecisionEvidence({
      async loadEvidence() { reads++; return []; },
    }, scope, pins), { code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    strictEqual(reads, 0);
  }
});

for (const change of ['none', 'version', 'tenant', 'adapter', 'removed', 'extra', 'foreign-extra', 'rewrite', 'expand']) {
  it('checks A10 evidence against the original selection during lookup - ' + change, async () => {
    const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
    const pin = { source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      document_version: 1, source_hash: 'a'.repeat(64) };
    const pins = [pin];
    const check = verifyA10DecisionEvidence({
      async loadEvidence(_tenant, lookup, ids) {
        await Promise.resolve();
        if (change === 'version') pin.document_version++;
        if (change === 'tenant') scope.tenant_id = 'other';
        if (change === 'adapter') Object.assign(lookup, { client_id: 'other' });
        if (change === 'rewrite') Object.assign(ids, { 0: pin.document_record_id });
        if (change === 'expand') Object.assign(ids, { 1: pin.document_record_id });
        if (change === 'removed') pins.pop();
        const rows = pins.map(row => ({ ...lookup, ...row }));
        if (change === 'extra' || change === 'foreign-extra') {
          rows.push({ ...scope, ...pin, source_id: 'cccccccc-0000-4000-8000-000000000003',
            tenant_id: change === 'extra' ? scope.tenant_id : 'other' });
        }
        return rows.map(row => ({ ...row, quarantine_status: 'CLEAN',
          document_status: 'VERIFIED' })) as unknown as Awaited<ReturnType<Parameters<typeof verifyA10DecisionEvidence>[0]['loadEvidence']>>;
      },
    }, scope, pins);
    if (change === 'none') await check;
    // The lookup is frozen: storage that tries to change it fails, and nothing is decided.
    else if (['adapter', 'rewrite', 'expand'].includes(change)) await rejects(check, { code: 'WORKFORCE_EVIDENCE_UNAVAILABLE', status: 503 });
    else await rejects(check, { code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    strictEqual(scope.client_id, 'client');
  });
}

for (const mode of ['throw', 'reject', 'invalid', 'sparse', 'null-row', 'blank-id', 'denied', 'missing']) {
  it('distinguishes A10 evidence failure from refusal and removal for ' + mode, async () => {
    const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
    const pins = [{ source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      document_version: 1, source_hash: 'a'.repeat(64) }];
    let reads = 0;
    await rejects(verifyA10DecisionEvidence({
      loadEvidence() {
        reads++;
        if (mode === 'sparse') return Promise.resolve(new Array(1) as never);
        if (mode === 'null-row') return Promise.resolve([null] as never);
        if (mode === 'blank-id') return Promise.resolve([{ source_id: ' ' }] as never);
        if (mode === 'throw') throw new Error('adapter offline');
        if (mode === 'reject') return Promise.reject(new Error('adapter offline'));
        if (mode === 'denied') throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
        if (mode === 'invalid') return Promise.resolve(null as never);
        return Promise.resolve([]);
      },
    }, scope, pins), mode === 'denied' ? { code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 }
      : mode === 'missing' ? { code: 'STALE_EVIDENCE_CONFLICT', status: 409 }
      : { code: 'WORKFORCE_EVIDENCE_UNAVAILABLE', status: 503 });
    strictEqual(reads, 1);
  });
}

for (const mode of ['typed', 'transport', 'denied', 'wrong-status', 'release-failed', 'claim-lost']) {
  it('handles A10 claimed evidence failure for ' + mode, async () => {
    const error = mode === 'denied' ? new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403)
      : mode === 'wrong-status' ? new WorkforceError('WORKFORCE_EVIDENCE_UNAVAILABLE', 403)
      : mode === 'transport' ? new Error('offline')
      : new WorkforceError('WORKFORCE_EVIDENCE_UNAVAILABLE', 503);
    const updates: unknown[] = [];
    const result = handleA10EvidenceReadFailure(error, {
      updateJobStatus(...args) {
        updates.push(args);
        if (mode === 'claim-lost') throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
        if (mode === 'release-failed') throw new Error('offline');
        return Promise.resolve({} as never);
      },
    }, 'tenant', 'job', 'claim');
    const denied = mode === 'denied' || mode === 'wrong-status';
    await rejects(result, denied ? (caught: unknown) => caught === error
      : mode === 'claim-lost' ? { code: 'WORKFORCE_JOB_CLAIM_CONFLICT', status: 409 }
      : { code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    deepStrictEqual(updates, denied ? [] : [['tenant', 'job', 'QUEUED',
      { claim_id: 'claim', error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE' }]]);
  });
}
