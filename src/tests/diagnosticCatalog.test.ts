import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_CHECKS, DIAGNOSTIC_MODULES, FINDING_MOVES, FINDING_STATES, SEVERITIES, certainty, checkById, reproduction } from '../shared/diagnosticCatalog';
import { repositoryResults, runtimeResults, sealBundle, verifyBundle, type RuntimeFacts, type VerificationRecord } from '../server/diagnostics/evidence';
import { summarize } from '../server/diagnostics/summary';

const COMMIT = 'a'.repeat(40);
const record = (over: Record<string, string> = {}): VerificationRecord => ({ commit: COMMIT,
  suites: Object.fromEntries([...new Set(DIAGNOSTIC_CHECKS.flatMap(c => c.suites ?? []))].map(n => [n, { status: over[n] ?? 'PASSED' }])) });
const by = (results: Array<{ checkId: string }>, id: string) => results.find(r => r.checkId === id) as any;
const healthy: RuntimeFacts = { agents: { total: 61, reserved: ['A39'] }, securityEvents: { mode: 'DURABLE', failed: 0, dropped: 0 }, serverErrors: 0, database: { state: 'OK', schema: 'DATABASE_READY' } };

describe('diagnostic catalogue', () => {
  it('has ten modules, each with at least one check and its own identifiers', () => {
    expect(DIAGNOSTIC_MODULES.map(m => m.id)).toEqual(['DAG01', 'DAG02', 'DAG03', 'DAG04', 'DAG05', 'DAG06', 'DAG07', 'DAG08', 'DAG09', 'DAG10']);
    for (const m of DIAGNOSTIC_MODULES) expect(DIAGNOSTIC_CHECKS.filter(c => c.module === m.id).length, m.id).toBeGreaterThan(0);
    expect(new Set(DIAGNOSTIC_CHECKS.map(c => c.id)).size).toBe(DIAGNOSTIC_CHECKS.length);
    for (const c of DIAGNOSTIC_CHECKS) { expect(c.id).toMatch(/^DAG\d\d-\d\d$/); expect(SEVERITIES).toContain(c.severity); expect(c.recommendation && c.regression, c.id).toBeTruthy(); }
  });
  it('says for every check what goes wrong when it fails and how the finding is measured again', () => {
    for (const c of DIAGNOSTIC_CHECKS) { expect(c.impact, c.id).toMatch(/^[A-Z].{15,200}\.$/); expect(reproduction(c), c.id).toMatch(/^[A-Z].+\.$/); }
    expect(new Set(DIAGNOSTIC_CHECKS.map(c => c.impact)).size).toBe(DIAGNOSTIC_CHECKS.length);
    expect(reproduction(checkById.get('DAG01-02')!)).toContain('npm run verify -- --only unit');
  });
  it('calls a finding confirmed only after a person confirmed it, and external when others have to act', () => {
    for (const state of ['DETECTED', 'INVESTIGATING'] as const) expect(certainty('DAG05-05', state)).toBe('SUSPECTED');
    for (const state of ['VALIDATED', 'RECOMMENDED', 'APPROVED', 'REPAIRED', 'TESTED', 'VERIFIED', 'REPORTED'] as const) expect(certainty('DAG05-05', state)).toBe('CONFIRMED');
    expect(certainty('DAG05-05', 'FALSE_POSITIVE')).toBe('FALSE_ALARM'); expect(certainty('DAG05-05', 'FALSE_POSITIVE_PROPOSED')).toBe('SUSPECTED'); expect(certainty('DAG08-03', 'DETECTED')).toBe('EXTERNAL');
  });
  it('gives every part of the complete check to one module, so that no failure stays unseen', () => {
    const names = execFileSync(process.execPath, ['scripts/release/verify.mjs', '--list'], { encoding: 'utf8' }).split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean).sort();
    expect(names.length).toBeGreaterThan(30); expect(DIAGNOSTIC_CHECKS.flatMap(c => c.suites ?? []).sort()).toEqual(names);
  });
  it('marks database, access and tax findings as a matter for people', () => {
    for (const c of DIAGNOSTIC_CHECKS.filter(c => ['DAG02', 'DAG03', 'DAG05', 'DAG06', 'DAG09'].includes(c.module) && c.source !== 'REPOSITORY')) expect(c.repair, c.id).toBe('HUMAN_ONLY');
  });
  it('leads every finding only through approval to a repair, and through a test to verified', () => {
    const reach = (from: string, without: string, seen = new Set<string>()): Set<string> => { if (from === without || seen.has(from)) return seen; seen.add(from); for (const n of FINDING_MOVES[from as keyof typeof FINDING_MOVES]) reach(n, without, seen); return seen; };
    expect(reach('DETECTED', 'APPROVED').has('REPAIRED')).toBe(false); expect(reach('DETECTED', 'TESTED').has('VERIFIED')).toBe(false); expect(reach('DETECTED', 'VERIFIED').has('REPORTED')).toBe(false);
    for (const s of FINDING_STATES) expect(FINDING_MOVES[s]).toBeDefined();
  });
});

describe('evidence from the repository', () => {
  const input = (r = record(), over = {}) => ({ commit: COMMIT, record: r, hosted: null, gaps: [] as Array<{ id: string; severity: string; title: string; status: string }>, ...over });
  it('passes only what the record of this commit shows as passed', () => {
    const results = repositoryResults(input());
    expect(by(results, 'DAG01-01').outcome).toBe('PASS'); expect(by(results, 'DAG08-03')).toMatchObject({ outcome: 'NOT_MEASURED' });
    expect(by(repositoryResults(input(record({ unit: 'FAILED' }))), 'DAG01-02')).toMatchObject({ outcome: 'FINDING', subjects: [{ subject: 'unit' }] });
  });
  it.each(['BLOCKED', 'INCOMPLETE', 'PENDING', 'RUNNING', 'SKIPPED'])('never counts %s as passed', status => {
    expect(by(repositoryResults(input(record({ backup: status }))), 'DAG09-02')).toMatchObject({ outcome: 'NOT_MEASURED', reason: expect.stringContaining('backup') });
  });
  it('a failure stays visible when another part of the same check was not finished', () => {
    expect(by(repositoryResults(input(record({ backup: 'FAILED', recovery: 'BLOCKED' }))), 'DAG09-02').outcome).toBe('FINDING');
  });
  it('a record of another commit proves nothing', () => {
    const results = repositoryResults(input({ ...record(), commit: 'b'.repeat(40) }, { gaps: null }));
    expect(results.filter(r => r.outcome === 'PASS')).toEqual([]);
  });
  it('a part that was made with another commit counts as not measured', () => {
    const r = record(); r.suites.unit = { status: 'PASSED', commit: 'b'.repeat(40) };
    expect(by(repositoryResults(input(r)), 'DAG01-02')).toMatchObject({ outcome: 'NOT_MEASURED' });
  });
  it('reads the checks at GitHub and the open blockers', () => {
    const gaps = [{ id: 'R1', severity: 'P0', title: 'Keys', status: 'OPEN' }, { id: 'R2', severity: 'P1', title: 'Decision', status: 'BLOCKED_APPROVAL' }, { id: 'R3', severity: 'P1', title: 'Done', status: 'CLOSED' }, { id: 'R4', severity: 'P3', title: 'Small', status: 'OPEN' }];
    const results = repositoryResults(input(record(), { gaps, hosted: { commit: COMMIT, checks: [{ name: 'Build', status: 'passed' }, { name: 'Preview', status: 'skipped' }] } }));
    expect(by(results, 'DAG10-01').subjects.map((s: any) => s.subject)).toEqual(['R1', 'R2']); expect(by(results, 'DAG08-03').outcome).toBe('PASS');
    expect(by(repositoryResults(input(record(), { hosted: { commit: COMMIT, checks: [{ name: 'Build', status: 'pending' }] } })), 'DAG08-03').outcome).toBe('NOT_MEASURED');
    expect(by(repositoryResults(input(record(), { hosted: { commit: COMMIT, checks: [{ name: 'Build', status: 'failed' }] } })), 'DAG08-03').outcome).toBe('FINDING');
    expect(by(repositoryResults(input(record(), { hosted: { commit: 'b'.repeat(40), checks: [{ name: 'Build', status: 'passed' }] } })), 'DAG08-03').outcome).toBe('NOT_MEASURED');
    expect(by(repositoryResults(input(record(), { gaps: null })), 'DAG10-01').outcome).toBe('NOT_MEASURED');
  });
  it('refuses a bundle that was changed afterwards or has unknown checks', () => {
    const bundle = sealBundle({ commit: COMMIT, clean: true, collectedAt: '2026-12-26T10:00:00Z', results: repositoryResults(input()) });
    expect(verifyBundle(bundle)).toMatchObject({ ok: true });
    expect(verifyBundle({ ...bundle, commit: 'b'.repeat(40) })).toEqual({ ok: false, reason: 'EVIDENCE_CHANGED' });
    expect(verifyBundle(sealBundle({ ...bundle, results: [{ checkId: 'DAG99-01', outcome: 'PASS' }] }))).toEqual({ ok: false, reason: 'EVIDENCE_INVALID' });
    expect(verifyBundle(sealBundle({ ...bundle, results: [{ checkId: 'DAG02-01', outcome: 'PASS' }] }))).toEqual({ ok: false, reason: 'EVIDENCE_INVALID' }); // a file cannot answer for the database
    expect(verifyBundle(sealBundle({ ...bundle, clean: false }))).toEqual({ ok: false, reason: 'EVIDENCE_OF_UNCOMMITTED_CODE' });
    for (const bad of [null, 'x', [], {}, { results: [] }]) expect(verifyBundle(bad)).toMatchObject({ ok: false });
  });
});

describe('evidence from the running server', () => {
  it('passes a healthy server', () => { expect(runtimeResults(healthy).every(r => r.outcome === 'PASS')).toBe(true); });
  it('names what is wrong, and says NOT_MEASURED for what it cannot know', () => {
    expect(by(runtimeResults({ ...healthy, securityEvents: { mode: 'DURABLE', failed: 2, dropped: 0 } }), 'DAG03-03').outcome).toBe('FINDING');
    expect(by(runtimeResults({ ...healthy, securityEvents: { mode: 'MEMORY_ONLY' } }), 'DAG03-03').outcome).toBe('NOT_MEASURED');
    expect(by(runtimeResults({ ...healthy, agents: { total: 61, reserved: [] } }), 'DAG04-01').outcome).toBe('FINDING');
    expect(by(runtimeResults({ ...healthy, agents: { total: 60, reserved: ['A39'] } }), 'DAG04-01').outcome).toBe('FINDING');
    expect(by(runtimeResults({ ...healthy, serverErrors: 3 }), 'DAG07-03')).toMatchObject({ outcome: 'FINDING' });
    expect(by(runtimeResults({ ...healthy, serverErrors: null }), 'DAG07-03').outcome).toBe('NOT_MEASURED');
    expect(by(runtimeResults({ ...healthy, database: { state: 'UNAVAILABLE', schema: 'DATABASE_UNAVAILABLE' } }), 'DAG09-03').outcome).toBe('NOT_MEASURED');
    expect(by(runtimeResults({ ...healthy, database: { state: 'OK', schema: 'MIGRATIONS_MISSING' } }), 'DAG09-03').outcome).toBe('FINDING');
  });
});

describe('summary', () => {
  it('never calls a module healthy when something was not measured, and gives no score', () => {
    const results = DIAGNOSTIC_CHECKS.map(c => ({ checkId: c.id, outcome: 'PASS' as const }));
    expect(summarize(results).modules.every(m => m.state === 'PASSED')).toBe(true);
    expect(summarize(results.filter(r => r.checkId !== 'DAG01-02')).modules[0]).toMatchObject({ state: 'INCOMPLETE', passed: 2, findings: 0, notMeasured: 1 });
    expect(summarize([...results.slice(1), { checkId: 'DAG01-01', outcome: 'FINDING' as const, subjects: [{ subject: 'typecheck' }] }]).modules[0]).toMatchObject({ state: 'FINDINGS', worst: 'HIGH' });
    expect(summarize([]).modules.every(m => m.state === 'NOT_MEASURED')).toBe(true);
    expect(JSON.stringify(summarize(results))).not.toMatch(/score|percent/i);
  });
});
