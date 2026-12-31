import { it } from 'vitest';
import { deepStrictEqual, throws } from 'node:assert';
import { buildEvidencePins, detectStaleEvidence, verifyAuthorizedEvidence } from '../server/ai/workforce/authority';

type Inputs = Parameters<typeof detectStaleEvidence>;
const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const pin = {
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_version: 1, source_hash: 'a'.repeat(64),
};
const live = { ...pin, ...scope, quarantine_status: 'CLEAN', document_status: 'VERIFIED' } as const;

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

function intake(second: typeof alias) {
  return verifyAuthorizedEvidence([pin.source_id, second.source_id],
    [{ ...live, ...second }, live], scope as Inputs[2], 10);
}

for (const conflict of [{ document_version: 2 }, { source_hash: 'b'.repeat(64) }]) {
  it(`rejects inconsistent ${Object.keys(conflict)[0]} before evidence pinning`, () => {
    throws(() => intake({ ...alias, ...conflict }),
      { code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 });
  });
}

it('preserves selection order for matching aliases and distinct duplicate documents', () => {
  for (const second of [alias, { ...alias, document_record_id: alias.source_id }]) {
    deepStrictEqual(intake(second), [live, { ...live, ...second }]);
  }
});

it('matches uppercase UUID selections to lowercase storage rows without rewriting evidence', () => {
  deepStrictEqual(verifyAuthorizedEvidence([pin.source_id.toUpperCase()], [live], scope as Inputs[2], 10), [live]);
  deepStrictEqual(check([{ ...pin, source_id: pin.source_id.toUpperCase() }], [live]),
    { stale: false, reason: null });
});

it('rejects duplicate UUID rows even when casing differs', () => {
  const repeated = { ...live, source_id: live.source_id.toUpperCase() };
  deepStrictEqual(check([pin], [live, repeated]), { stale: true, reason: 'EVIDENCE_SOURCE_AMBIGUOUS' });
  throws(() => verifyAuthorizedEvidence([pin.source_id], [live, repeated], scope as Inputs[2], 10),
    { code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 });
});

it('keeps opaque source keys case sensitive', () => {
  deepStrictEqual(check([{ ...pin, source_id: 'Ref' }], [{ ...live, source_id: 'ref' }]),
    { stale: true, reason: 'EVIDENCE_MISSING:Ref' });
});

it('accepts document UUID case changes without changing the pinned value', () => {
  const stored = Object.freeze({ ...pin, document_record_id: pin.document_record_id.toUpperCase() });
  deepStrictEqual(check([stored], [live]), { stale: false, reason: null });
  deepStrictEqual(check([stored], [{ ...live, document_version: 2 }]),
    { stale: true, reason: `EVIDENCE_VERSION_CHANGED:${pin.source_id}` });
});

it('detects document replacement for different UUIDs and case-sensitive opaque IDs', () => {
  for (const [before, after] of [[pin.document_record_id, alias.source_id], ['Doc', 'doc']]) {
    deepStrictEqual(check([{ ...pin, document_record_id: before }], [{ ...live, document_record_id: after }]),
      { stale: true, reason: `EVIDENCE_DOCUMENT_CHANGED:${pin.source_id}` });
  }
});

it('rejects non-string document IDs before UUID comparison', () => {
  deepStrictEqual(check([pin], [{ ...live, document_record_id: [pin.document_record_id] }]),
    { stale: true, reason: 'EVIDENCE_METADATA_INVALID' });
});

it('keeps the fingerprint and pinned versions immutable without freezing caller data', () => {
  const row = { ...live };
  const snapshot = buildEvidencePins([row] as Parameters<typeof buildEvidencePins>[0]);
  deepStrictEqual(Reflect.set(snapshot.pins[0]!, 'document_version', 2), false);
  deepStrictEqual(Reflect.set(snapshot, 'fingerprint', 'forged'), false);
  deepStrictEqual(Reflect.set(row, 'document_version', 2), true);
  deepStrictEqual(snapshot.pins, [pin]);
});

it('reproduces the snapshot when retry input arrives in reverse order', () => {
  const rows = [live, { ...live, source_id: alias.source_id, document_record_id: alias.source_id }];
  const input = rows as Parameters<typeof buildEvidencePins>[0];
  deepStrictEqual(buildEvidencePins(input), buildEvidencePins([...input].reverse()));
});

for (const field of ['tenant_id', 'client_id', 'tax_case_id', 'tax_year'] as const) {
  it(`rejects matching missing ${field} on both case and evidence`, () => {
    const incomplete = { ...scope, [field]: undefined } as Inputs[2];
    const rows = [{ ...live, ...incomplete }];
    throws(() => verifyAuthorizedEvidence([pin.source_id], rows, incomplete, 10),
      { code: 'WORKFORCE_INVALID_SCOPE' });
    deepStrictEqual(detectStaleEvidence([pin], rows, incomplete),
      { stale: true, reason: 'EVIDENCE_SCOPE_INVALID' });
  });
}

for (const document_record_id of [` ${pin.document_record_id}`, `${pin.document_record_id}\t`, 'Doc ']) {
  it(`rejects padded document identity ${JSON.stringify(document_record_id)} before duplicate grouping`, () => {
    const padded = { ...live, document_record_id };
    throws(() => verifyAuthorizedEvidence([pin.source_id], [padded], scope as Inputs[2], 10),
      { code: 'WORKFORCE_EVIDENCE_METADATA_INVALID' });
    deepStrictEqual(check([{ ...pin, document_record_id }], [padded]),
      { stale: true, reason: 'EVIDENCE_METADATA_INVALID' });
  });
}

it('cannot mask a changed document by replacing the live lookup', () => {
  const rows = Object.defineProperty([{ ...live, document_version: 2 }], 'map', {
    value: () => [[pin.source_id, live]],
  });
  deepStrictEqual(check([pin], rows), { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' });
});

it('rejects substituted storage readers before intake or revalidation', () => {
  let reads = 0;
  const getter = Object.defineProperty([live], 0, { get() { reads++; return live; } });
  const iterator = Object.defineProperty([live], Symbol.iterator, {
    value: function* () { reads++; yield live; },
  });
  for (const rows of [getter, iterator]) {
    throws(() => verifyAuthorizedEvidence([pin.source_id], rows, scope as Inputs[2], 10),
      { code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 });
    deepStrictEqual(check([pin], rows), { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' });
    deepStrictEqual(check(rows, [live]), { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' });
  }
  deepStrictEqual(reads, 0);
});

it('accepts frozen storage and pin arrays', () => {
  deepStrictEqual(check(Object.freeze([pin]), Object.freeze([live])), { stale: false, reason: null });
});

it('rejects changing source identities before authorization, pinning or review', () => {
  let reads = 0;
  const row = {
    ...live,
    get source_id() { return ++reads === 1 ? pin.source_id : pin.document_record_id; },
  };
  const invalid = { code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 };
  throws(() => verifyAuthorizedEvidence([pin.source_id], [row] as Inputs[1], scope as Inputs[2], 10), invalid);
  throws(() => buildEvidencePins([row] as Parameters<typeof buildEvidencePins>[0]), invalid);
  deepStrictEqual(check([pin], [row]), { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' });
  deepStrictEqual(check([row], [live]), { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' });
  deepStrictEqual(reads, 0);
});
