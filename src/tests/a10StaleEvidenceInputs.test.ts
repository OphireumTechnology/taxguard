import { it } from 'vitest';
import { deepStrictEqual } from 'node:assert';
import { detectStaleEvidence } from '../server/ai/workforce/authority';

type Inputs = Parameters<typeof detectStaleEvidence>;
const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const pin = {
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_version: 1, source_hash: 'a'.repeat(64),
};
const live = { ...pin, ...scope, quarantine_status: 'CLEAN', document_status: 'VERIFIED' };

function check(pins: unknown, rows: unknown) {
  return detectStaleEvidence(pins as Inputs[0], rows as Inputs[1], scope as Inputs[2]);
}

it('accepts matching verified evidence', () => {
  deepStrictEqual(check([pin], [live]), { stale: false, reason: null });
});

for (const [label, invalid] of [
  ['missing collection', null], ['sparse collection', new Array(1)],
  ['null row', [null]], ['blank source', [{ source_id: ' ' }]],
] as const) {
  it(`rejects ${label} in pinned and live evidence without throwing`, () => {
    const expected = { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' };
    deepStrictEqual(check(invalid, [live]), expected);
    deepStrictEqual(check([pin], invalid), expected);
  });
}

for (const invalid of [
  { document_record_id: ' ' }, { document_version: 0 }, { document_version: 1.5 },
  { document_version: Number.MAX_SAFE_INTEGER + 1 }, { source_hash: undefined },
  { source_hash: 'z'.repeat(64) },
]) {
  it(`rejects matching invalid metadata for ${Object.keys(invalid)[0]} = ${Object.values(invalid)[0]}`, () => {
    deepStrictEqual(check([{ ...pin, ...invalid }], [{ ...live, ...invalid }]),
      { stale: true, reason: 'EVIDENCE_METADATA_INVALID' });
  });
}

it('preserves the reason for a changed live version', () => {
  deepStrictEqual(check([pin], [{ ...live, document_version: 2 }]),
    { stale: true, reason: `EVIDENCE_VERSION_CHANGED:${pin.source_id}` });
});

const alias = {
  ...pin, source_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  document_record_id: pin.document_record_id.toUpperCase(),
};

for (const conflict of [{ document_version: 2 }, { source_hash: 'b'.repeat(64) }]) {
  it(`rejects conflicting ${Object.keys(conflict)[0]} across sources for one document`, () => {
    const second = { ...alias, ...conflict };
    deepStrictEqual(check([pin, second], [{ ...live, ...second }, live]),
      { stale: true, reason: 'EVIDENCE_METADATA_INVALID' });
  });
}

it('accepts consistent aliases and identical hashes on distinct documents', () => {
  for (const second of [alias, { ...alias, document_record_id: alias.source_id }]) {
    deepStrictEqual(check([pin, second], [{ ...live, ...second }, live]), { stale: false, reason: null });
  }
});
