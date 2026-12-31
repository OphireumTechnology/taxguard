// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { computeProgressiveFederalTax } from '../server/tax/taxCalculationEngine';
import { shareOfCents, shareOfDollars } from '../server/exactCents';
import { wholeCents } from '../server/taxguard/bookkeeping/reportMoney';

describe('whole cents', () => {
  it('accepts every amount in cents, also very large ones', () => {
    for (let i = 0; i < 20_000; i++) { const cents = 99_999_999_999 - i * 4_999_937; expect(wholeCents(cents / 100)).toBe(cents); expect(wholeCents(-cents / 100)).toBe(-cents); }
    expect(wholeCents(0)).toBe(0); expect(wholeCents(0.1 + 0.7)).toBeNull(); expect(wholeCents(1_000_000_000_000)).toBe(100_000_000_000_000);
  });
  it.each([0.001, 10.005, 1.999, Number.NaN, Infinity, 1e13])('refuses %s', value => { expect(wholeCents(value)).toBeNull(); });
});

// The rates and limits are not confirmed by a CPA (R7). This proves only that the arithmetic is exact.
describe('arithmetic of the progressive calculation', () => {
  it('rounds half a cent the same way for every income', () => {
    const steps = [[1192500, 10n], [4847500, 12n], [10335000, 22n], [19730000, 24n], [25052500, 32n], [62635000, 35n], [Infinity, 37n]] as const;
    for (let cents = 5; cents < 90_000_000; cents += 4_405) {
      let from = 0, sum = 0n;
      for (const [limit, percent] of steps) { if (cents <= from) break; sum += BigInt(Math.min(cents, limit) - from) * percent; from = limit; }
      expect(Math.round(computeProgressiveFederalTax(cents / 100, 'SINGLE') * 100)).toBe(Number((sum + 50n) / 100n));
    }
    expect(computeProgressiveFederalTax(458950.1, 'SINGLE')).toBe(130179.79); // was 130179.78
  });
});

describe('shares of an amount', () => {
  it('always rounds exactly half a cent up', () => {
    expect(shareOfDollars(160052.83, 1, 2)).toBe(80026.42); // was 80026.41
    expect(shareOfDollars(233472.3, 15, 100)).toBe(35020.85); // was 35020.84
    expect(shareOfDollars(75783, 55, 1000)).toBe(4168.07); // was 4168.06
    expect(shareOfCents(7835, 87570, 100)).toBe(6861110); // quantity 78.35 at 875.70: 68,611.095
    expect(shareOfCents(-3, 1, 2)).toBe(-1); expect(shareOfCents(-4, 1, 2)).toBe(-2); expect(shareOfCents(0, 1, 2)).toBe(0);
  });
  it('half of every odd amount in cents goes up', () => {
    for (let cents = 1; cents < 2_000_000; cents += 38) expect(shareOfCents(cents, 1, 2)).toBe((cents + 1) / 2);
  });
});
