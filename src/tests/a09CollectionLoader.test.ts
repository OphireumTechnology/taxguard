import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { collectionSnapshot } from '../server/ai/workforce/collectionSnapshot';
import type { WorkforceCaseRecord } from '../server/ai/workforce/contracts';

const record = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026,
  case_record_id: 'row', engagement_id: 'eng', active_stage: 2 } as WorkforceCaseRecord;
async function read(rows: unknown[]) {
  const db = { transaction: async (fn: any) => fn({ query: async (sql: string, args: unknown[]) => {
    assert.deepEqual(args, ['t','c','case',2026,'row','eng']);
    assert.match(sql, /c.active_stage = 2/);
    assert.match(sql, /r.case_id = c.case_id|c.case_id = r.case_id/);
    return { rows };
  } }) };
  const env = new PgWorkforceEnvironment(db as any, async () => null);
  return collectionSnapshot({ ...record, stageTwoManifest: await env.loadCollectionManifest(record) });
}
const item = { requirement_id: 'a', required: true, status: 'VERIFIED', revision: '5000' };
test('maps stored requirements and uses the newest revision', async () => {
  const snapshot = await read([item, { ...item, requirement_id: 'b', status: 'UPLOADED', revision: '6000' },
    { ...item, requirement_id: 'c', required: false, status: 'MISSING' }]);
  assert.equal(snapshot?.mandatory_open, 1);
  assert.equal(snapshot?.manifest_version, 6000);
  assert.deepEqual(snapshot?.requirements.map(r => r.category), ['resolved','pending','missing']);
});
test('distinguishes an empty case from lost scope and rejects invalid records', async () => {
  assert.equal((await read([{ requirement_id: null }]))?.requirements.length, 0);
  for (const rows of [[], [item,item], [{ ...item, required: null }], [{ ...item, revision: null }],
    [{ ...item, status: 'UNKNOWN' }], Array(501).fill(item)]) await assert.rejects(read(rows));
});

test('all database requirement statuses preserve their A09 review outcome', async () => {
  for (const [status, category] of Object.entries({
    MISSING: 'missing', REQUESTED: 'missing', UPLOADED: 'pending', UNDER_REVIEW: 'pending',
    VERIFIED: 'resolved', ACCEPTED: 'resolved', REJECTED: 'correction',
    WAIVED: 'resolved', NOT_APPLICABLE: 'resolved',
  })) {
    const snapshot = await read([{ ...item, status }]);
    assert.equal(snapshot?.requirements[0].category, category, status);
    assert.equal(snapshot?.mandatory_open, category === 'resolved' ? 0 : 1, status);
    assert.equal(snapshot?.outstanding_evidence, category === 'missing' || category === 'correction', status);
  }
});
test('derived manifest labels cannot mark raw database requirements resolved', async () => {
  for (const status of ['SATISFIED', 'COLLECTION_ACCEPTED']) {
    await assert.rejects(read([{ ...item, status }]));
  }
});
