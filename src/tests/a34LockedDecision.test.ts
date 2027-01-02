import { it } from 'vitest';
import { strictEqual, rejects } from 'node:assert';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';

for (const mode of ['deadlock', 'exhausted', 'transport', 'retry', 'maker', 'role', 'receipt', 'revoked', 'early', 'missing-time', 'invisible']) {
  it('A34 locked decision - ' + mode, async () => {
    const succeeds = mode === 'retry' || mode === 'deadlock';
    const request = { agent_id: 'A34', reviewer_uid: 'reader', reviewer_role: mode === 'role' ? 'admin' : 'reviewer',
      decision: 'ACKNOWLEDGE', bound_evidence_versions: [], bound_evidence_fingerprint: 'fp',
      recorded_at: '2026-12-01T00:00:00.123Z', synthetic_staging_gate_used: false, authoritative_mutation: false,
      rationale: mode === 'invisible' ? '\u200B' : 'Read the checklist', tenant_id: 'tenant', advisory_id: 'a', client_id: 'c', tax_case_id: 'case',
      tax_year: 2026, decision_id: 'id' };
    const original = structuredClone(request);
    let reads = 0, writes = 0;
    const sql = { async query(statement: string, params: unknown[]) {
      if (!statement.includes('taxguard_audit_log')) strictEqual(statement.includes("000Z$', 'Z'"), true);
      if (statement.includes('FOR UPDATE')) {
        reads++;
        if (mode === 'transport') throw Object.assign(new Error('lost'), { code: '08006' });
        if (mode === 'exhausted' || (reads === 1 && succeeds)) {
          request.reviewer_uid = 'changed';
          throw Object.assign(new Error('retry'), { code: mode === 'retry' ? '40001' : '40P01' });
        }
        return { rows: [{ advisory_created_at: mode === 'missing-time' ? null :
          mode === 'early' ? '2026-12-01T00:00:00.123001Z' : '2026-12-01T00:00:00.123000Z',
          requested_by: mode === 'maker' ? 'READER' : 'maker', pins_match: true,
          required_reviewer_role: 'REVIEWER', evidence_fingerprint: 'fp', decision_permitted: true,
          permitted_decisions: mode === 'revoked' ? [] : ['ACKNOWLEDGE'] }] };
      }
      // The decision also goes to the audit log, in the same transaction and after it was stored.
      if (statement.includes('taxguard_audit_log')) { strictEqual(writes, 1); return { rows: [] }; }
      writes++;
      strictEqual(params[9], 'reader');
      return { rows: [{ ...original, tenant_id: mode === 'receipt' ? 'other' : 'tenant' }] };
    } };
    const store = new SqlWorkforceStore({ transaction: (run: (db: typeof sql) => Promise<unknown>) => run(sql) } as never);
    const result = store.recordDecisionAtomic(request as Parameters<SqlWorkforceStore['recordDecisionAtomic']>[0]);
    if (succeeds) {
      strictEqual((await result).reviewer_uid, 'reader');
      strictEqual(reads, 2);
    } else await rejects(result, { code: mode === 'transport' ? '08006' : mode === 'invisible' ? 'WORKFORCE_INVALID_DECISION_REQUEST' :
      ['exhausted', 'receipt', 'early', 'missing-time'].includes(mode) ? 'WORKFORCE_DECISION_UNCONFIRMED' :
      mode === 'maker' ? 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' :
      mode === 'role' ? 'WORKFORCE_REVIEWER_ROLE_DENIED' : 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
    if (mode === 'exhausted') strictEqual(reads, 3);
    if (mode === 'transport') strictEqual(reads, 1);
    strictEqual(writes, succeeds || mode === 'receipt' ? 1 : 0);
  });
}
