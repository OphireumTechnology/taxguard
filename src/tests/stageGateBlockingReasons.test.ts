import { describe, expect, it } from 'vitest';

// A stage gate must never read a damaged list of blocking reasons as "nothing blocks" (D88; also pull requests 124 and 128).
const NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen'];
const modules = import.meta.glob('../server/taxguard/stage*ServerGate.ts', { eager: true }) as Record<string, Record<string, any>>;
const gate = (name: string) => modules[`../server/taxguard/stage${name}ServerGate.ts`][`evaluateStage${name}ServerGate`];
/** Every requirement met: booleans true, counts zero, and only the blocking reasons under test. */
const snapshot = (blockingReasons: unknown) => new Proxy({} as Record<string, unknown>, {
  get: (_t, key) => key === 'blockingReasons' ? blockingReasons : key === 'dossier' ? undefined : key === 'aiOnlyDecision' ? false : /^unresolved|^open|count$/i.test(String(key)) ? 0 : true,
});

it('covers every stage gate in the code', () => { expect(Object.keys(modules)).toHaveLength(NAMES.length); });

describe.each(NAMES.map((name, i) => [String(i + 1).padStart(2, '0'), name]))('stage %s', (number, name) => {
  it('passes without blocking reasons and keeps a real one', () => {
    expect(gate(name)(snapshot(undefined)).passed).toBe(true);
    expect(gate(name)(snapshot([])).passed).toBe(true);
    const blocked = gate(name)(snapshot(['Pending review']));
    expect(blocked.passed).toBe(false);
    expect(blocked.evidence.blockingReasons).toContain('Pending review');
  });
  it.each([null, false, 0, 1, '', 'blocked', {}, [''], [' '], [null], [1], Array(1)].map(v => [JSON.stringify(v), v]))('refuses the damaged list %s without throwing', (_label, value) => {
    const decision = gate(name)(snapshot(value));
    expect(decision.passed).toBe(false);
    expect(decision.evidence.blockingReasons.join()).toContain(`Stage ${number} requirement failed: `);
    expect(decision.evidence.blockingReasons.every((r: unknown) => typeof r === 'string' && r.trim())).toBe(true);
  });
});
