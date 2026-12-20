import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert';
import { dispatchA11EvidenceDraft } from '../server/ai/workforce/a11EvidenceDraft';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const row = { ...scope, source_id: id, document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_status: 'VERIFIED', quarantine_status: 'CLEAN', document_version: 2, source_hash: 'a'.repeat(64) } as const;
const request = { scope, evidence_source_ids: [id], evidence_versions: [row],
  case_facts: [{ factKey: 'income', value: 0, sourceId: id, sourceVersion: 2 }] };
const reader: Parameters<typeof dispatchA11EvidenceDraft>[0] = {
  verifyActor: async () => ({ uid: 'staff', role: 'accountant', tenant_id: 'firm', status: 'active' }),
  loadCase: async () => ({ ...scope, active_stage: 3, status: 'ACTIVE', case_record_id: 'record',
    engagement_id: 'engagement', client_uid: 'customer', preparer_uid: 'staff', reviewer_uid: 'other' }),
  isStaffAssigned: async () => true,
  getKillSwitches: async () => ({ global_stop: false, stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
  loadEvidence: async () => [row],
};

it('returns an advisory draft pinned to the server version', async () => {
  const result = await dispatchA11EvidenceDraft(reader, 'test', request);
  strictEqual(result.draft.structuredResult?.linkedCount, 1);
  strictEqual(result.snapshot.pins[0]?.document_version, 2);
});

it('ignores claimed clearance and rejects foreign evidence', async () => {
  for (const patch of [{ quarantine_status: 'QUARANTINED' }, { tenant_id: 'foreign' }] as const) {
    await rejects(dispatchA11EvidenceDraft({ ...reader, loadEvidence: async () => [{ ...row, ...patch }] },
      'test', request), { code: 'tenant_id' in patch ? 'WORKFORCE_EVIDENCE_SCOPE_MISMATCH' : 'WORKFORCE_EVIDENCE_QUARANTINED' });
  }
});

it('denies unassigned staff before reading documents', async () => {
  let reads = 0;
  await rejects(dispatchA11EvidenceDraft({ ...reader, isStaffAssigned: async () => false,
    loadEvidence: async () => { reads++; return [row]; } }, 'test', request),
  { code: 'WORKFORCE_CASE_NOT_ASSIGNED' });
  strictEqual(reads, 0);
});
