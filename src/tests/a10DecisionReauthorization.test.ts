import { it } from 'vitest';
import { strictEqual, rejects } from 'node:assert';
import { persistA10Decision } from '../server/ai/workforce/a10DuplicateWorkflow';
import { WorkforceError, type WorkforceHumanDecisionRecord } from '../server/ai/workforce/contracts';

const record = { tenant_id: 'tenant', advisory_id: 'advisory', reviewer_uid: 'reviewer',
  decision_id: 'id', decision: 'ESCALATE', rationale: 'Review these records',
  bound_evidence_fingerprint: 'a'.repeat(64) } as WorkforceHumanDecisionRecord;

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
