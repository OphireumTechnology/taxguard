import { expect, it } from 'vitest';
import { validA10DecisionTime } from '../server/ai/workforce/a10DuplicateWorkflow';

const start = '2026-12-15T08:00:00.000Z';
it('accepts equal timestamps and later decisions across time zones', () => {
  expect(validA10DecisionTime(start, start)).toBe(true);
  expect(validA10DecisionTime(start, '2026-12-15T16:00:00.001+08:00')).toBe(true);
});

it('rejects a receipt predating its advisory even across offsets', () => {
  expect(validA10DecisionTime(start, '2026-12-15T15:59:59.999+08:00')).toBe(false);
});

it('rejects unusable advisory and receipt clocks', () => {
  for (const invalid of [null, undefined, 0, '', 'invalid']) {
    expect(validA10DecisionTime(invalid, start)).toBe(false);
    expect(validA10DecisionTime(start, invalid)).toBe(false);
  }
});
