import { it } from 'vitest';
import { strictEqual, notStrictEqual } from 'node:assert';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const fact = { factKey: 'income', value: 0, sourceId: '12' };
function run(facts: unknown, ids: unknown = ['12'], tenantId = 'firm') {
  return dispatchSpecializedAgent({ agentId: 'A11', tenantId, clientId: 'client',
    taxCaseId: 'case', taxYear: 2026, workflowStage: 3, actorUid: 'staff', actorRole: 'accountant',
    payload: { case_facts: facts, evidence_source_ids: ids } });
}

it('rejects empty, ambiguous and malformed evidence', () => {
  for (const facts of [[], [null], [fact, fact], [{ factKey: 'income' }]]) {
    strictEqual(run(facts).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  }
  strictEqual(run([fact], ['12', '12']).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  strictEqual(run([fact], [12]).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
});

it('does not coerce numeric references or lose missing links', () => {
  strictEqual(run([{ ...fact, sourceId: 12 }]).riskLevel, 'HIGH');
  strictEqual(run([fact], []).riskLevel, 'HIGH');
});

it('keeps zero-valued matching facts advisory and tenant-bound', () => {
  const draft = run([fact]);
  strictEqual(draft.findings[0]?.code, 'A11_EVIDENCE_CHAIN_DRAFT');
  strictEqual(draft.structuredResult?.linkedCount, 1);
  strictEqual(draft.structuredResult?.chainHash, run([fact]).structuredResult?.chainHash);
  notStrictEqual(draft.structuredResult?.chainHash, run([fact], ['12'], 'other').structuredResult?.chainHash);
});
