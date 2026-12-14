import { expect, it } from 'vitest';
import { createDocumentDuplicateHandler } from '../server/ai/documents/DocumentDuplicateAdvisory';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const c = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function run(ids: string[], selected: unknown = [a,b], onRead: () => void = () => {}) {
  const evidence = ids.map(source_id => ({
    source_id, document_record_id: source_id, document_status: 'RELEASED',
    document_version: 1, quarantine_status: 'CLEAN', source_hash: 'f'.repeat(64),
  }));
  const executor = { execute: async () => {
    onRead();
    return {output: {capability_id:'document.read', evidence}};
  } };
  const handler = createDocumentDuplicateHandler(executor as unknown as Parameters<typeof createDocumentDuplicateHandler>[0], 'synthetic');
  return handler({
    agent_id:'A10', purpose:'DOCUMENT_DUPLICATE_CHECK', workflow_stage:3,
    operation_id:c, evidence_source_ids:selected,
  } as unknown as Parameters<typeof handler>[0], new AbortController().signal);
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
