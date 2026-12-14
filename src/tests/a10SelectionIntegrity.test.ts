import { expect, it } from 'vitest';
import { createDocumentDuplicateHandler, inspectSelectedDocumentDuplicates } from '../server/ai/documents/DocumentDuplicateAdvisory';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const c = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function run(ids: string[], selected: unknown = [a,b], onRead: () => void = () => {}, overrides: Record<string, unknown> = {}, signal = new AbortController().signal) {
  const evidence = ids.map(source_id => ({
    source_id, document_record_id: source_id, document_status: 'RELEASED',
    document_version: 1, quarantine_status: 'CLEAN', source_hash: 'f'.repeat(64),
  }));
  const executor = { execute: async () => {
    onRead();
    return {status:'ADVISORY', human_review_required:true, authoritative_mutation:false,
      provider_export_allowed:false, provenance:{root_id:a, operation_id:c, evidence}, ...overrides, output: {capability_id:'document.read', evidence}};
  } };
  const handler = createDocumentDuplicateHandler(executor as unknown as Parameters<typeof createDocumentDuplicateHandler>[0], 'synthetic');
  return handler({
    agent_id:'A10', purpose:'DOCUMENT_DUPLICATE_CHECK', workflow_stage:3,
    root_id:a, operation_id:c, evidence_source_ids:selected,
  } as unknown as Parameters<typeof handler>[0], signal);
}

it('accepts reordered evidence and preserves requested identifiers for human review', async () => {
  expect(await run([b,a.toUpperCase()])).toMatchObject({
    evidence_source_ids:[a,b], human_review_required:true, action_executed:false,
    finding_codes:['EVIDENCE_REQUIRED'],
  });
});
it('rejects partial evidence', async () => {
  await expect(run([a])).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
});
it('rejects a substituted source even with identical bytes', async () => {
  await expect(run([a,c])).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
});
it('rejects extra sources', async () => {
  await expect(run([a,b,c])).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
});
it('rejects duplicate selection aliases', async () => {
  await expect(run([a,b],[a,a.toUpperCase()])).rejects.toThrow('AI_DOCUMENT_METADATA_INVALID');
});

for (const [name, selection] of [
  ['null', null], ['scalar', a], ['invalid UUID', [a,'bad']],
  ['non-string', [a,42]], ['sparse', Array(2)], ['empty', []],
  ['oversized', Array(11).fill(a)], ['alias', [a,a.toUpperCase()]],
] as const) {
  it('refuses ' + name + ' selection before document lookup', async () => {
    let reads = 0;
    await expect(run([a], selection, () => { reads++; })).rejects.toThrow('AI_DOCUMENT_METADATA_INVALID');
    expect(reads).toBe(0);
  });
}

function aliasRows() {
  return [a,b].map(source_id => ({
    source_id, document_record_id: c, document_status: 'RELEASED' as const,
    document_version: 1, quarantine_status: 'CLEAN' as const, source_hash: 'a'.repeat(64),
  }));
}

it('counts matching aliases as one document', () => {
  expect(inspectSelectedDocumentDuplicates(aliasRows()).duplicate_groups).toEqual([]);
});

it('rejects conflicting statuses for the same document version in either order', () => {
  const rows = aliasRows();
  const verified = {...rows[1]!, document_record_id: c.toUpperCase(), document_status: 'VERIFIED' as const};
  for (const pair of [[rows[0]!, verified], [verified, rows[0]!]]) {
    expect(() => inspectSelectedDocumentDuplicates(pair)).toThrow('AI_DOCUMENT_METADATA_INVALID');
  }
});

it('allows different review statuses for distinct records with identical bytes', () => {
  const rows = aliasRows();
  const report = inspectSelectedDocumentDuplicates([
    rows[0]!, {...rows[1]!, document_record_id: b, document_status: 'VERIFIED'},
  ]);
  expect(report.duplicate_groups).toEqual([{source_hash:'a'.repeat(64), document_record_ids:[b,c]}]);
});

for (const [label, overrides] of [
  ['wrong root', {provenance:{root_id:b, operation_id:c}}],
  ['wrong operation', {provenance:{root_id:a, operation_id:b}}],
  ['missing provenance', {provenance:null}],
  ['non-advisory status', {status:'FAILED'}],
  ['missing review gate', {human_review_required:false}],
  ['mutation', {authoritative_mutation:true}],
  ['provider export', {provider_export_allowed:true}],
] as const) {
  it('rejects a document receipt with ' + label, async () => {
    await expect(run([a,b], [a,b], undefined, overrides)).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
  });
}

it('discards a late result after cancellation', async () => {
  const controller = new AbortController();
  await expect(run([a,b], [a,b], () => controller.abort(), {}, controller.signal))
    .rejects.toThrow('AI_OPERATION_CANCELLED');
});

function snapshotRow(id: string) {
  return { source_id:id, document_record_id:id, document_status:'RELEASED',
    document_version:1, quarantine_status:'CLEAN', source_hash:'f'.repeat(64) };
}

function withSnapshot(evidence: unknown) {
  return run([a,b], [a,b], undefined, {provenance:{root_id:a, operation_id:c, evidence}});
}

for (const [label, evidence] of [
  ['missing snapshot', undefined],
  ['missing source', [snapshotRow(a)]],
  ['duplicate source', [snapshotRow(a), snapshotRow(b), snapshotRow(a.toUpperCase())]],
  ['changed version', [snapshotRow(a), {...snapshotRow(b), document_version:2}]],
  ['changed hash', [snapshotRow(a), {...snapshotRow(b), source_hash:'0'.repeat(64)}]],
  ['reassigned record', [snapshotRow(a), {...snapshotRow(b), document_record_id:c}]],
  ['changed status', [snapshotRow(a), {...snapshotRow(b), document_status:'VERIFIED'}]],
  ['quarantine', [snapshotRow(a), {...snapshotRow(b), quarantine_status:'HELD'}]],
] as const) {
  it('rejects authorization snapshot mismatch for ' + label, async () => {
    await expect(withSnapshot(evidence)).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
  });
}

it('ignores unrelated snapshot records and matches UUIDs independent of order and case', async () => {
  expect(await withSnapshot([snapshotRow(c), snapshotRow(b), snapshotRow(a.toUpperCase())]))
    .toMatchObject({evidence_source_ids:[a,b], human_review_required:true});
});
