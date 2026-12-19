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
