import { sha256Json } from '../server/ai/workforce/authority';
import { it } from 'vitest';
import { strictEqual, deepStrictEqual, rejects } from 'node:assert';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { validA10DecisionTime } from '../shared/a10ReviewTime';

it('rejects a decision one microsecond before advisory creation through SQL projections', async () => {
  const date = new Date('2026-01-01T00:00:00.123Z');
  const sql = {
    async query(statement: string, params: string[]) {
      deepStrictEqual(params, ['tenant', 'advisory']);
      const precise = statement.includes("AT TIME ZONE 'UTC'") && statement.includes('SS.US');
      if (!statement.includes('FROM ai_workforce_decisions')) {
        return { rows: [{ tenant_id: "tenant", advisory_id: "advisory", created_at: date, precise_created_at: precise ? '2026-01-01T00:00:00.123002Z' : undefined }] };
      }
      return { rows: [{ tenant_id: 'tenant', advisory_id: 'advisory', decision_id: 'id', agent_id: 'A10', authoritative_mutation: false,
        matches_advisory: true, recorded_at: precise ? '2026-01-01T00:00:00.123001Z' : date }] };
    },
  };
  const store = new SqlWorkforceStore({
    transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
  } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
  const advisory = await store.getAdvisory('tenant', 'advisory');
  const [decision] = await store.listAdvisoryDecisions('tenant', 'advisory');
  strictEqual(advisory?.created_at, '2026-01-01T00:00:00.123002Z');
  strictEqual(decision.recorded_at, '2026-01-01T00:00:00.123001Z');
  strictEqual(validA10DecisionTime(advisory?.created_at, decision.recorded_at), false);
});

for (const created of ['2026-01-01T00:00:00.123002Z', 'invalid', null]) {
  it('blocks an unverifiable locked advisory time before A10 insert: ' + created, async () => {
    const pins = [{ source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      document_version: 1, source_hash: 'a'.repeat(64) }];
    const fingerprint = sha256Json(pins);
    const statements: string[] = [];
    const sql = {
      async query(statement: string) {
        statements.push(statement);
        return { rows: [{ advisory_created_at: created, evidence_fingerprint: fingerprint,
          pins_match: true, requested_by: 'maker', decision_permitted: true,
          required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ESCALATE'] }] };
      },
    };
    const store = new SqlWorkforceStore({
      transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    await rejects(store.recordDecisionAtomic({
      tenant_id: 'tenant', advisory_id: 'advisory', reviewer_uid: 'reviewer', agent_id: 'A10', decision: 'ESCALATE',
      bound_evidence_versions: pins, bound_evidence_fingerprint: fingerprint,
      recorded_at: '2026-01-01T00:00:00.123001Z', synthetic_staging_gate_used: true,
    } as unknown as Parameters<SqlWorkforceStore['recordDecisionAtomic']>[0]),
    { code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    strictEqual(statements.length, 1);
    strictEqual(statements[0].includes('AS advisory_created_at'), true);
    strictEqual(statements[0].includes('FOR UPDATE'), true);
  });
}

const makerId = 'aaaaaaaa-0000-4000-8000-000000000001';
for (const [maker, reviewer] of [[makerId, makerId.toUpperCase()], ['', 'reviewer'],
  ['maker', ' reviewer'], ['maker', 'maker'], ['Maker', 'maker']]) {
  it('blocks ambiguous or identical A10 principals before insert ' + JSON.stringify([maker, reviewer]), async () => {
    const pins = [{ source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      document_version: 1, source_hash: 'a'.repeat(64) }];
    const fingerprint = sha256Json(pins);
    const statements: string[] = [];
    const sql = {
      async query(statement: string) {
        statements.push(statement);
        return { rows: [{ advisory_created_at: '2026-01-01T00:00:00Z', evidence_fingerprint: fingerprint,
          pins_match: true, requested_by: maker, decision_permitted: true,
          required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ESCALATE'] }] };
      },
    };
    const store = new SqlWorkforceStore({
      transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    await rejects(store.recordDecisionAtomic({
      tenant_id: 'tenant', advisory_id: 'advisory', reviewer_uid: reviewer, agent_id: 'A10', decision: 'ESCALATE',
      bound_evidence_versions: pins, bound_evidence_fingerprint: fingerprint,
      recorded_at: '2026-01-01T00:00:00.123001Z', synthetic_staging_gate_used: true,
    } as unknown as Parameters<SqlWorkforceStore['recordDecisionAtomic']>[0]),
    { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED', status: 403 });
    strictEqual(statements.length, 1);
    strictEqual(statements[0].includes('AS advisory_created_at'), true);
    strictEqual(statements[0].includes('FOR UPDATE'), true);
  });
}

for (const mode of ['retry-deadlock', 'deadlock-limit', 'transport', 'equivalent', 'retry-revoked', 'invalid-flag', 'invalid-match', 'missing-action', 'client-role', 'unknown-role', 'short', 'invisible', 'long', 'retry-reviewer', 'retry-version', 'tenant', 'reviewer', 'time', 'pins', 'multiple']) {
  it('verifies A10 RETURNING inside the transaction - ' + mode, async () => {
    const pins = [{ source_id: makerId, document_record_id: 'bbbbbbbb-0000-4000-8000-000000000002',
      document_version: 1, source_hash: 'a'.repeat(64) }];
    const decision = {
      decision_id: 'id', tenant_id: 'tenant', advisory_id: 'advisory', client_id: 'client',
      tax_case_id: 'case', tax_year: 2026, reviewer_uid: 'reviewer', reviewer_role: 'reviewer',
      agent_id: 'A10', decision: 'ESCALATE', rationale: 'Review duplicate records',
      bound_evidence_versions: pins, bound_evidence_fingerprint: sha256Json(pins),
      recorded_at: '2026-01-01T00:00:00.123001Z', synthetic_staging_gate_used: true,
      authoritative_mutation: false,
    } as unknown as Parameters<SqlWorkforceStore['recordDecisionAtomic']>[0];
    if (mode.endsWith('-role')) Object.assign(decision, { reviewer_role: mode.split('-')[0] });
    if (mode === 'short') Object.assign(decision, { rationale: '   short   ' });
    if (mode === 'invisible') Object.assign(decision, { rationale: 'short' + '\u200b'.repeat(10) });
    if (mode === 'long') Object.assign(decision, { rationale: 'x'.repeat(2001) });
    const expected = structuredClone(decision);
    const retry = mode.startsWith('retry-');
    const denied = ['retry-revoked', 'invalid-flag', 'missing-action'].includes(mode);
    let inserts = 0;
    let attempts = 0;
    let committed = false;
    const sql = {
      async query(statement: string, params: unknown[]) {
        if (statement.includes('FOR UPDATE')) attempts++;
        if (mode === 'transport') throw Object.assign(new Error('connection lost'), { code: 'ECONNRESET' });
        if (mode === 'deadlock-limit' || (mode === 'retry-deadlock' && attempts === 1)) {
          throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
        }
        if (statement.includes('FOR UPDATE') && attempts === 1 && retry) {
          if (mode === 'retry-reviewer') Object.assign(decision, { reviewer_uid: 'other' });
          else if (mode === 'retry-version') pins[0].document_version++;
          throw Object.assign(new Error('serialization failure'), { code: '40001' });
        }
        if (statement.includes('FOR UPDATE')) return { rows: [{
          advisory_created_at: '2026-01-01T00:00:00Z', evidence_fingerprint: decision.bound_evidence_fingerprint,
          pins_match: mode === 'invalid-match' ? 'false' : true, requested_by: 'maker',
          decision_permitted: mode === 'invalid-flag' ? 'false' : mode !== 'retry-revoked',
          required_reviewer_role: 'PENDING_OWNER_APPROVAL',
          permitted_decisions: mode === 'missing-action' || mode === 'retry-revoked' ? ['DISMISS'] : ['ESCALATE'],
        }] };
        if (statement.includes('taxguard_audit_log')) return { rows: [] };
        inserts++;
        if (retry) {
          strictEqual(params[9], expected.reviewer_uid);
          deepStrictEqual(JSON.parse(String(params[8])), expected.bound_evidence_versions);
          return { rows: [expected] };
        }
        const row = { ...decision, tenant_id: mode === 'tenant' ? 'other' : 'tenant',
          reviewer_uid: mode === 'reviewer' ? 'other' : 'reviewer',
          recorded_at: mode === 'time' ? '2026-01-01T00:00:00.123002Z' : '2026-01-01T01:00:00.123001+01:00',
          bound_evidence_versions: mode === 'pins' ? [] : pins };
        return { rows: mode === 'multiple' ? [row, row] : [row] };
      },
    };
    const store = new SqlWorkforceStore({
      async transaction(run: (connection: typeof sql) => Promise<unknown>) {
        const value = await run(sql);
        committed = true;
        return value;
      },
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    const result = store.recordDecisionAtomic(decision);
    if (mode === 'transport') await rejects(result, { code: 'ECONNRESET' });
    else if (denied) await rejects(result, { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
    else if (mode === 'invalid-match') await rejects(result, { code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    else if (retry || mode === 'equivalent') strictEqual((await result).decision_id, 'id');
    else if (mode.endsWith('-role')) await rejects(result, { code: 'WORKFORCE_REVIEWER_ROLE_DENIED', status: 403 });
    else if (mode === 'short' || mode === 'invisible' || mode === 'long') await rejects(result, { code: 'WORKFORCE_INVALID_DECISION_REQUEST', status: 400 });
    else await rejects(result, { code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    if (denied || mode === 'invalid-match') strictEqual(inserts, 0);
    strictEqual(committed, !denied && (retry || mode === 'equivalent'));
    if (mode === 'deadlock-limit' || mode === 'transport') strictEqual(inserts, 0);
    if (mode === 'retry-deadlock') strictEqual(inserts, 1);
    strictEqual(attempts, mode === 'deadlock-limit' ? 3 : retry ? 2 : 1);
  });
}

const scopedDecision = {
  decision_id: 'one', authoritative_mutation: false,
  agent_id: 'A10', tenant_id: 'tenant', advisory_id: 'advisory',
  recorded_at: '2026-01-01T00:00:00.123001Z',
};

function readHistory(input: typeof scopedDecision[]) {
  const rows = input.map(row => ({ ...row, matches_advisory: true }));
  const sql = { async query() { return { rows }; } };
  const store = new SqlWorkforceStore({
    transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
  } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
  return store.listAdvisoryDecisions('tenant', 'advisory');
}

it('preserves scoped A10 review history with microsecond precision', async () => {
  deepStrictEqual(await readHistory([scopedDecision]), [scopedDecision]);
});

for (const field of ['tenant_id', 'advisory_id'] as const) {
  it(`rejects the full A10 review history on a mismatched ${field}`, async () => {
    await rejects(readHistory([scopedDecision, { ...scopedDecision, decision_id: 'two', [field]: 'foreign' }]),
      { code: 'WORKFORCE_DECISION_UNCONFIRMED' });
  });
}

it('withholds foreign A10 advisories before exposing evidence to a reviewer', async () => {
  const advisory = { ...scopedDecision, created_at: scopedDecision.recorded_at };
  for (const field of ['tenant_id', 'advisory_id'] as const) {
    const sql = { async query() { return { rows: [{ ...advisory, [field]: 'foreign' }] }; } };
    const store = new SqlWorkforceStore({
      transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    strictEqual(await store.getAdvisory('tenant', 'advisory'), null);
  }
});

const caseRow = {
  human_review_required: true, authoritative_mutation: false, external_submission_allowed: false, permitted_decisions: [],
  tenant_id: 'tenant', tax_case_id: 'case', agent_id: 'A10',
  advisory_id: 'one', created_at: '2026-01-01T00:00:00.123001Z',
};

function caseStore(rows: typeof caseRow[]) {
  const sql = { async query() { return { rows }; } };
  return new SqlWorkforceStore({
    transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
  } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
}

for (const field of ['tenant_id', 'tax_case_id', 'agent_id'] as const) {
  it(`withholds the complete A10 case list on a mismatched ${field}`, async () => {
    const store = caseStore([caseRow, { ...caseRow, advisory_id: 'two', [field]: 'A11' }]);
    await rejects(store.listCaseAdvisories('tenant', 'case', 'A10'),
      { code: 'WORKFORCE_ADVISORY_SCOPE_MISMATCH', status: 503 });
  });
}

it('allows different agents within the same case when no agent filter is requested', async () => {
  const store = caseStore([caseRow, { ...caseRow, advisory_id: 'two', agent_id: 'A11' }]);
  const rows = await store.listCaseAdvisories('tenant', 'case');
  deepStrictEqual(rows.map(row => row.agent_id), ['A10', 'A11']);
});

for (const kind of ['case', 'history'] as const) {
  it(`breaks equal timestamp ties by ID in A10 ${kind} SQL`, async () => {
    const queries: string[] = [];
    const sql = { async query(statement: string) {
      queries.push(statement.replace(/\s+/g, ' '));
      return { rows: [] };
    } };
    const store = new SqlWorkforceStore({
      transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    if (kind === 'case') {
      await store.listCaseAdvisories('tenant', 'case', 'A10');
      strictEqual(queries[0].includes('ORDER BY created_at DESC, advisory_id DESC LIMIT 100'), true);
    } else {
      await store.listAdvisoryDecisions('tenant', 'advisory');
      strictEqual(queries[0].includes('a.evidence_pins = ai_workforce_decisions.bound_evidence_versions'), true);
      strictEqual(queries[0].includes('a.evidence_fingerprint = ai_workforce_decisions.bound_evidence_fingerprint'), true);
      strictEqual(queries[0].includes('ORDER BY ai_workforce_decisions.recorded_at DESC, decision_id DESC'), true);
    }
  });
}
