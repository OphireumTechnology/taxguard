import { expect, it } from 'vitest';
import { runA34ReviewerSupport, runA35QualityControl, runA36SignatureReadiness, runA37FilingReadiness, runA38FilingManifest } from '../server/ai/workforce/batches/batch4ReviewRelease';
import type { ReturnFacts } from '../server/ai/workforce/contracts';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';

// The counts themselves are tested on real PostgreSQL in tests-db/taxReturnSignaturePackage. Synthetic data only.
const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
const done: ReturnFacts = { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: 1 };
type Facts = { open_points?: number | null; serious_diagnostics?: number | null; returns?: ReturnFacts | null } | undefined;
const context = (facts: Facts) => ({ scope, evidence: [], actor: { uid: 'rev-1', tenant_id: 't', role: 'senior_reviewer', status: 'active' },
  caseRecord: { ...scope, status: 'READY', active_stage: 14, preparer_uid: 'prep-1', reviewer_uid: 'rev-1', client_uid: 'c-1',
    ...(facts ? { preparationFacts: { open_points: 0, approved_calculations: 1, serious_diagnostics: 0, returns: done, ...facts } } : {}) } }) as never;
const now = Date.now();
const claims = { second_level_review_signed: true, critical_diagnostics: 0, qc_approved: true, final_return_locked: true, approved_return_version: 1, package_return_version: 1, package_issued_at_ms: now - 1000, package_expires_at_ms: now + 100000,
  form_8879_signed: true, cpa_release_recorded: true, blocking_diagnostics: 0, open_exceptions: 0 };
const handlers = { A35: runA35QualityControl, A36: runA36SignatureReadiness, A37: runA37FilingReadiness };
const check = (agent: keyof typeof handlers, key: string, facts: Facts, payload: Record<string, unknown> = claims) =>
  (handlers[agent](context(facts), payload).structured_data as { checks: Record<string, boolean> }).checks[key];

it.each([
  ['A35', 'second_level_review_signed', { returns: { ...done, approved: 0 } }], ['A35', 'zero_critical_diagnostics', { serious_diagnostics: 1 }],
  ['A36', 'qc_approved', { returns: { ...done, quality_passed: 0 } }], ['A36', 'final_return_locked', { returns: { ...done, authorized: 0 } }], ['A36', 'package_current', { returns: { ...done, released: 0 } }],
  ['A37', 'form_8879_signed', { returns: { ...done, signed: 0 } }], ['A37', 'cpa_release_recorded', { returns: { ...done, authorized: 0 } }], ['A37', 'zero_blocking_diagnostics', { serious_diagnostics: 2 }], ['A37', 'zero_open_points', { open_points: 1 }],
] as const)('%s: a record refutes the entry for %s', (agent, key, against) => {
  expect(check(agent, key, against)).toBe(false);
  expect(check(agent, key, {})).toBe(true); // the records agree
  expect(check(agent, key, undefined)).toBe(true); // no records: the entry stands, as before
  expect(check(agent, key, { returns: null, serious_diagnostics: null, open_points: null })).toBe(true);
});
it('a good record never stands in for an entry that is missing', () => {
  for (const [agent, key] of [['A35', 'second_level_review_signed'], ['A36', 'qc_approved'], ['A37', 'form_8879_signed'], ['A37', 'zero_blocking_diagnostics']] as const) expect(check(agent, key, {}, {})).toBe(false);
});
it('one finished return of two is not enough, and no return at all refutes an approval', () => {
  for (const returns of [{ ...done, current: 2 }, { current: 0, approved: 0, quality_passed: 0, authorized: 0, released: 0, signed: 0 }]) expect(check('A36', 'qc_approved', { returns })).toBe(false);
  expect(check('A37', 'form_8879_signed', { returns: { ...done, signed: null } })).toBe(true); // this database keeps no signatures
});
it('A34 asks about the diagnostics and open points on record', () => {
  const run = (facts: Facts, unresolved_diagnostics: unknown) => runA34ReviewerSupport(context(facts), { workpapers_complete: true, unresolved_diagnostics }).structured_data as { unresolved_diagnostics: number; review_questions: string[] };
  expect(run({ serious_diagnostics: 3, open_points: 2 }, 0)).toMatchObject({ unresolved_diagnostics: 3, review_questions: expect.arrayContaining(['Resolve 3 open diagnostic(s).', 'Close the 2 open point(s) of the case.']) });
  expect(run({ serious_diagnostics: 1 }, 4).unresolved_diagnostics).toBe(4); expect(run({}, 0).unresolved_diagnostics).toBe(0);
  for (const wrong of [-1, 0.5, '0']) expect(() => run({ serious_diagnostics: 3 }, wrong)).toThrow('INVALID_REVIEW_CHECKLIST');
});
it('A38 names unfinished records as a reason', () => {
  const run = (facts: Facts) => (runA38FilingManifest(context(facts), { included_forms: ['FORM 1040'], readiness_passed: true }).structured_data as { blockers: string[] }).blockers.includes('CASE_RECORDS_INCOMPLETE');
  for (const facts of [{ open_points: 1 }, { serious_diagnostics: 1 }, { returns: { ...done, authorized: 0 } }, { returns: { ...done, signed: 0 } }]) expect(run(facts)).toBe(true);
  expect(run({})).toBe(false);
  for (const facts of [undefined, { returns: null }, { open_points: null }, { serious_diagnostics: null }, { returns: { ...done, signed: null } }]) expect(run(facts)).toBe(true);
});
it('asks only for records that this database has, and answers null for the rest', async () => {
  const environment = (kept: Record<string, boolean>, asked: string[]) => new PgWorkforceEnvironment({ transaction: async (work: (sql: unknown) => unknown) => work({ query: async (text: string) => {
    asked.push(text); return { rows: [text.includes('AS runs') ? { points: false, runs: false } : text.includes('AS signatures') ? kept : { n: 2, ...done, signed: null }] }; } }) } as never, async () => null);
  const ask = async (kept: Record<string, boolean>) => { const asked: string[] = []; return { facts: await environment(kept, asked).loadPreparationFacts({ tenant_id: 't', tax_case_id: 'k' } as never, true), asked }; };
  const none = await ask({ diagnostics: false, returns: false, signatures: false });
  expect(none.facts).toEqual({ open_points: null, approved_calculations: null, serious_diagnostics: null, returns: null }); expect(none.asked).toHaveLength(2);
  const some = await ask({ diagnostics: true, returns: true, signatures: false });
  expect(some.facts).toMatchObject({ serious_diagnostics: 2, returns: { current: 1, signed: null } }); expect(some.asked.at(-1)).not.toContain('taxguard_external');
});
