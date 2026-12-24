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
  it('never hides a raw database error', () => {
    expect(assess('f', [run({ ok: false, code: '23514', message: 'x' }, wrote(0), { alongside: true })]).result).toBe('RAW_DATABASE_ERROR');
  });
});
