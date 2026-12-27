import { it } from 'vitest';
import { deepStrictEqual, strictEqual, notStrictEqual } from 'node:assert';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const fact = { factKey: 'income', value: 0, sourceId: '12' };
function run(facts: unknown, ids: unknown = ['12'], tenantId = 'firm', evidence_versions?: unknown) {
  return dispatchSpecializedAgent({ agentId: 'A11', tenantId, clientId: 'client',
    taxCaseId: 'case', taxYear: 2026, workflowStage: 3, actorUid: 'staff', actorRole: 'accountant',
    payload: { evidence_versions, case_facts: facts, evidence_source_ids: ids } });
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

const row = { source_id: '12', document_version: 2 };
const pinned = { ...fact, sourceVersion: 2 };
it('excludes stale and missing versions from the linked count', () => {
  const draft = run([pinned, { ...fact, factKey: 'old', sourceVersion: 1 },
    { ...fact, factKey: 'unknown' }], ['12'], 'firm', [row]);
  strictEqual(draft.structuredResult?.linkedCount, 1);
  strictEqual(draft.findings[0]?.code, 'A11_STALE_SOURCE_VERSION');
  strictEqual(draft.findings[1]?.code, 'A11_UNLINKED_CASE_FACTS');
});

it('rejects conflicting, unselected and malformed version rows', () => {
  for (const rows of [[row, row], [{ ...row, source_id: 'other' }], [{ ...row, document_version: 0 }]]) {
    strictEqual(run([pinned], ['12'], 'firm', rows).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  }
});

it('requires current metadata for pinned facts and binds the version to the draft', () => {
  strictEqual(run([pinned]).riskLevel, 'HIGH');
  const current = run([pinned], ['12'], 'firm', [row]);
  strictEqual(current.riskLevel, 'LOW');
  notStrictEqual(current.structuredResult?.chainHash,
    run([pinned], ['12'], 'firm', [{ ...row, document_version: 3 }]).structuredResult?.chainHash);
});

const cleared = { ...row, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
it('excludes blocked sources even when versions match', () => {
  for (const source of [{ ...cleared, quarantine_status: 'QUARANTINED' },
    { ...cleared, document_status: 'SUPERSEDED' }, { ...row, document_status: 'VERIFIED' },
    { ...row, quarantine_status: 'CLEAN' }]) {
    const draft = run([pinned], ['12'], 'firm', [source]);
    strictEqual(draft.structuredResult?.linkedCount, 0);
    strictEqual(draft.findings[0]?.code, 'A11_SOURCE_NOT_CLEARED');
    strictEqual(draft.riskLevel, 'HIGH');
  }
});

it('binds changes to clearance to the draft without dropping valid links', () => {
  const released = { ...cleared, document_status: 'RELEASED' };
  const draft = run([pinned], ['12'], 'firm', [released]);
  strictEqual(draft.structuredResult?.linkedCount, 1);
  strictEqual(draft.status, 'REVIEW_REQUIRED');
  notStrictEqual(draft.structuredResult?.chainHash,
    run([pinned], ['12'], 'firm', [cleared]).structuredResult?.chainHash);
});

it('refuses mismatched evidence scope without returning foreign fact keys or a fingerprint', () => {
  for (const patch of [{ tenant_id: 'foreign' }, { client_id: 'other' },
    { tax_case_id: 'other' }, { tax_year: 2025 }, { tax_year: '2026' }]) {
    const result = run([pinned], ['12'], 'firm', [{ ...cleared, ...patch }]);
    strictEqual(result.status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
    strictEqual(result.structuredResult?.linkedCount, 0);
    strictEqual(result.structuredResult?.chainHash, undefined);
  }
});

it('rejects a conflicting fact even if another alias matches', () => {
  const mixed = { ...fact, tenant_id: 'firm', tenantId: 'other' };
  strictEqual(run([mixed]).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  strictEqual(run([fact], ['12'], ' ').status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
});

it('accepts matching case scope for advisory review', () => {
  const source = { ...cleared, tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
  strictEqual(run([{ ...pinned, taxCaseId: 'case' }], ['12'], 'firm', [source]).structuredResult?.linkedCount, 1);
});

it('reproduces a draft fingerprint after reordering sources, facts and JSON keys', () => {
  const other = { factKey: 'credit', sourceId: '34', value: { amount: 42, units: 'USD' } };
  const ids = Object.freeze(['34', '12']);
  const facts = Object.freeze([fact, other]);
  const first = run(facts, ids).structuredResult;
  const retry = run([{ value: { units: 'USD', amount: 42 }, sourceId: '34', factKey: 'credit' },
    fact], ['12', '34']).structuredResult;
  strictEqual(first?.chainHash, retry?.chainHash);
  strictEqual(first?.chainHashVersion, 2);
});

it('keeps value array order and changed fact amounts significant', () => {
  const hash = (value: unknown) => run([{ ...fact, value }]).structuredResult?.chainHash;
  notStrictEqual(hash([1, 2]), hash([2, 1]));
  notStrictEqual(hash(0), hash(1));
});

const reference = { workpaperId: 'WP-1', requirementId: 'REQ-2' };

it('proposes only eligible workpaper links without returning financial values', () => {
  const input = { ...pinned, ...reference, value: 7654321 };
  const draft = run([input, { ...input, factKey: 'stale', sourceVersion: 1 },
    { ...input, factKey: 'missing', sourceId: 'unknown' }], ['12'], 'firm', [cleared]);
  deepStrictEqual(draft.structuredResult?.proposedLinks,
    [{ ...reference, factKey: 'income', sourceId: '12', sourceVersion: 2 }]);
  strictEqual(JSON.stringify(draft).includes('7654321'), false);
  const blocked = run([input], ['12'], 'firm', [{ ...cleared, quarantine_status: 'BLOCKED' }]);
  deepStrictEqual(blocked.structuredResult?.proposedLinks, []);
});

it('rejects partial and malformed workpaper references', () => {
  for (const fields of [{ workpaperId: 'WP' }, { requirementId: 'REQ' },
    { ...reference, workpaperId: '../file' }, { ...reference, requirementId: 1 }]) {
    strictEqual(run([{ ...fact, ...fields }]).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  }
});

it('binds reassigned workpapers to a new draft fingerprint', () => {
  const link = { ...fact, ...reference };
  notStrictEqual(run([link]).structuredResult?.chainHash,
    run([{ ...link, workpaperId: 'WP-2' }]).structuredResult?.chainHash);
});

const digest = 'a'.repeat(64);
const bound = { ...pinned, ...reference, sourceHash: digest };
it('withdraws a proposed link when content changes at the same version', () => {
  const draft = run([bound], ['12'], 'firm', [{ ...cleared, source_hash: 'b'.repeat(64) }]);
  deepStrictEqual(draft.structuredResult?.staleFactKeys, ['income']);
  deepStrictEqual(draft.structuredResult?.proposedLinks, []);
  strictEqual(draft.riskLevel, 'HIGH');
});

it('requires a matching inventory digest for a hash-bound fact', () => {
  deepStrictEqual(run([bound], ['12'], 'firm', [cleared]).structuredResult?.unlinkedFactKeys, ['income']);
  const matched = run([bound], ['12'], 'firm', [{ ...cleared, source_hash: digest }]);
  strictEqual(matched.structuredResult?.linkedCount, 1);
  strictEqual(JSON.stringify(matched).includes(digest), false);
});

it('binds supplied hashes to retry fingerprints and rejects malformed digests', () => {
  const draft = (source_hash: unknown) => run([pinned], ['12'], 'firm', [{ ...cleared, source_hash }]);
  notStrictEqual(draft(digest).structuredResult?.chainHash, draft('b'.repeat(64)).structuredResult?.chainHash);
  strictEqual(draft([digest]).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
  strictEqual(run([{ ...bound, sourceHash: 'bad' }]).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
});
