import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';

for (const mode of ['mutation', 'wrong-row', 'blank-id']) {
  it('binds the decision lookup before authentication: ' + mode, async () => {
    const request = {
      scope: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 },
      advisory_id: mode === 'blank-id' ? '   ' : 'original', request_id: 'request',
      expected_evidence_fingerprint: 'a'.repeat(64), decision: 'ACKNOWLEDGE' as const,
      rationale: 'Reviewed the selected documents',
    };
    let lookup: string | undefined;
    const env = { async verifyActor() {
      if (mode === 'mutation') request.advisory_id = 'replacement';
      return { uid: 'reviewer', tenant_id: 'tenant', status: 'active', role: 'reviewer' };
    } };
    const store = { async getAdvisory(tenant: string, id: string) {
      strictEqual(tenant, 'tenant');
      lookup = id;
      return mode === 'wrong-row' ? { advisory_id: 'replacement' } : null;
    } };
    const dispatcher = new WorkforceDispatcher(env as never, store as never);
    await rejects(dispatcher.recordHumanDecision('synthetic', request), {
      code: mode === 'blank-id' ? 'WORKFORCE_INVALID_DECISION_REQUEST' : 'WORKFORCE_ADVISORY_NOT_FOUND',
    });
    strictEqual(lookup, mode === 'blank-id' ? undefined : 'original');
  });
}
