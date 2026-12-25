import { describe, expect, it } from 'vitest';
// @ts-ignore plain JavaScript tool without type declarations
import { assess } from '../../scripts/release/race-report.mjs';

const wrote = (n: number, sameAnswer = false) => ({ ok: true, writes: n ? { t: n } : {}, sameAnswer });
const run = (overlapping: object, later: object, over = {}) => ({ fn: 'f', wrote: ['t'], waited: true, overlapping, later, ...over });
const race = (over = {}) => run(wrote(1, true), wrote(0), over), safe = (over = {}) => run(wrote(0, true), wrote(0, true), over);

describe('verdict on a function that was sent twice at the same moment', () => {
  it('reports a difference that nothing else explains, whatever the other runs say', () => {
    expect(assess('f', [safe(), race(), safe({ alongside: true })]).result).toBe('RACE');
  });
  it('does not blame the function for a third request, but asks for one run that shows it alone', () => {
    expect(assess('f', [race({ alongside: true }), safe({ alongside: true })]).result).toBe('UNCLEAR');
    expect(assess('f', [race({ alongside: true }), safe()])).toMatchObject({ result: 'SAFE', kinds: { DISTURBED: 1, REPLAYED: 1 } });
  });
  it('prefers complete databases to those that may hold an older version, and says when there is no other', () => {
    expect(assess('f', [race({ olderDatabase: true }), safe()])).toMatchObject({ result: 'SAFE', runs: 1 });
    expect(assess('f', [race({ olderDatabase: true })])).toMatchObject({ result: 'RACE', olderDatabaseOnly: true });
  });
  it('counts the runs that wrote without an audit record', () => {
    const recorded = { wrote: ['t', 'taxguard_audit_log'] };
    expect(assess('f', [safe(recorded), safe(recorded)])).toMatchObject({ records: ['taxguard_audit_log'] });
    expect(assess('f', [safe(recorded)])).not.toHaveProperty('withoutRecord');
    expect(assess('f', [safe(recorded), safe()])).toMatchObject({ withoutRecord: 1, reason: undefined });
    expect((assess('taxguard_comm_mark_read', [safe({ fn: 'taxguard_comm_mark_read' })]) as any).reason).toMatch(/marks an own conversation/);
  });
  it('never hides a raw database error', () => {
    expect(assess('f', [run({ ok: false, code: '23514', message: 'x' }, wrote(0), { alongside: true })]).result).toBe('RAW_DATABASE_ERROR');
  });
});
