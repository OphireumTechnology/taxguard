import { expect, it } from 'vitest';
import { verifyAuthorizedEvidence } from '../server/ai/workforce/authority';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const row = { ...scope, source_id: id, document_record_id: other, document_version: 1,
  source_hash: 'a'.repeat(64), quarantine_status: 'CLEAN', document_status: 'VERIFIED' } as const;
const extra = { ...row, source_id: other };

it('rejects unselected rows at submission', () => {
  expect(() => verifyAuthorizedEvidence([id], [row, extra], scope, 10)).toThrow();
});
it('rejects source aliases even if the loader echoes both', () => {
  const alias = id.toUpperCase();
  expect(() => verifyAuthorizedEvidence([id, alias], [row, { ...row, source_id: alias }], scope, 10)).toThrow();
});
it('rejects unsafe versions before pinning', () => {
  expect(() => verifyAuthorizedEvidence([id], [{ ...row, document_version: 2 ** 53 }], scope, 10)).toThrow();
});
it('retains the verified version after loader mutation', () => {
  const loaded = { ...row, document_version: 1 };
  const result = verifyAuthorizedEvidence([id], [loaded], scope, 10);
  loaded.document_version = 2;
  expect(result[0].document_version).toBe(1);
});
it('returns selected order', () => {
  expect(verifyAuthorizedEvidence([other, id], [row, extra], scope, 10)[0].source_id).toBe(other);
});
it('denies foreign tenant rows', () => {
  expect(() => verifyAuthorizedEvidence([id], [{ ...row, tenant_id: 'foreign' }], scope, 10)).toThrow();
});
