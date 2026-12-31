import { test } from 'vitest';
import assert from 'node:assert/strict';
import { sha256Json } from '../server/ai/workforce/authority';
import { collectionSnapshot, assertCollectionReview } from '../server/ai/workforce/collectionSnapshot';
import type { WorkforceCaseRecord, WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const item = { engagementId: 'e', taxYear: 2026, requirementId: 'r', requirementLevel: 'REQUIRED', status: 'MISSING' };
const manifest = { engagementId: 'e', taxYear: 2026, clientId: 'c', manifestId: 'm', manifestVersion: 1, requirements: [item] };
const record = { ...scope, status: 'ACTIVE', active_stage: 3, engagement_id: 'e', stageTwoManifest: manifest } as unknown as WorkforceCaseRecord;
function receipt(current: WorkforceCaseRecord) {
  const collection = collectionSnapshot(current);
  return { agent_id: 'A09', scope, workflow_stage: 3, human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false, evidence_pins: [],
    status: 'EVIDENCE_REQUIRED', structured_data: { collection_snapshot: collection },
    evidence_fingerprint: sha256Json({ scope, collection, fingerprint: sha256Json([]) }),
  } as unknown as WorkforceAdvisoryOutput;
}
test('matching empty or absent manifests cannot authorize review', () => {
  for (const stageTwoManifest of [undefined, { ...manifest, requirements: [] }]) {
    const current = { ...record, stageTwoManifest };
    assert.throws(() => assertCollectionReview(current, receipt(current)), /COLLECTION_REVIEW_UNAVAILABLE/);
  }
});
test('review requires current scope, stage, and human-only controls', () => {
  const saved = receipt(record);
  assert.doesNotThrow(() => assertCollectionReview(record, saved));
  for (const patch of [{ tenant_id: 'other' }, { client_id: 'other' }, { tax_case_id: 'other' },
    { tax_year: 2025 }, { active_stage: 2 }, { active_stage: 5 }]) {
    assert.throws(() => assertCollectionReview({ ...record, ...patch }, saved));
  }
  assert.throws(() => assertCollectionReview(record, { ...saved, workflow_stage: 2 }));
});
test('rejects substituted status, revision, pins and fingerprint', () => {
  for (const patch of [{ status: 'ADVISORY' }, { evidence_pins: [{ source_id: 'other' }] },
    { evidence_fingerprint: 'other' }, { structured_data: {} }]) {
    assert.throws(() => assertCollectionReview(record, { ...receipt(record), ...patch } as WorkforceAdvisoryOutput),
      /STALE_EVIDENCE_CONFLICT/);
  }
  assert.throws(() => assertCollectionReview({ ...record, stageTwoManifest: { ...manifest, manifestVersion: 2 } },
    receipt(record)), /STALE_EVIDENCE_CONFLICT/);
});

test('rechecks case status at disposition even when the A09 manifest is unchanged', () => {
  const saved = receipt(record);
  for (const status of ['ACTIVE', 'IN_REVIEW', 'READY'] as const)
    assert.doesNotThrow(() => assertCollectionReview({ ...record, status }, saved));
  for (const status of ['ON_HOLD', 'CLOSED', 'FILED', undefined, 'UNKNOWN'])
    assert.throws(() => assertCollectionReview({ ...record, status } as WorkforceCaseRecord, saved),
      { code: 'COLLECTION_REVIEW_UNAVAILABLE' });
});

test('A09 verifies stored versions even when the supplied fingerprint matches', () => {
  const pin = { source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    document_version: 1, source_hash: 'a'.repeat(64) };
  const second = { ...pin, source_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' };
  const collection = collectionSnapshot(record);
  function check(pins: unknown[]) {
    assertCollectionReview(record, { ...receipt(record), evidence_pins: pins,
      evidence_fingerprint: sha256Json({ scope, collection, fingerprint: sha256Json(pins) })
    } as unknown as WorkforceAdvisoryOutput);
  }
  check([]);
  check([pin, second]);
  for (const pins of [[null], [{ ...pin, document_version: 0 }], [{ ...pin, source_hash: 'bad' }],
    [pin, { ...pin, source_id: pin.source_id.toUpperCase() }],
    [pin, { ...second, document_version: 2 }], [pin, { ...second, source_hash: 'b'.repeat(64) }]]) {
    assert.throws(() => check(pins), { code: 'STALE_EVIDENCE_CONFLICT' });
  }
});
