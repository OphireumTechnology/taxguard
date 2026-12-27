import { it } from 'vitest';
import { strictEqual } from 'node:assert';
import { formatA10ReviewTime, sameA10Instant } from '../shared/a10ReviewTime';

it('keeps adjacent review instants distinct across UTC day boundaries', () => {
  const first = '2026-12-21T00:00:00.123001+08:00';
  const second = '2026-12-21T00:00:00.123002+08:00';
  strictEqual(formatA10ReviewTime(first), '2026-12-20T16:00:00.123001Z');
  strictEqual(formatA10ReviewTime(second), '2026-12-20T16:00:00.123002Z');
  strictEqual(sameA10Instant(first, formatA10ReviewTime(first)), true);
});

it('preserves short fractions and pre-epoch timestamps', () => {
  strictEqual(formatA10ReviewTime('2026-01-01T00:00:00.1Z'), '2026-01-01T00:00:00.100Z');
  strictEqual(formatA10ReviewTime('1969-12-31T23:59:59.999999Z'), '1969-12-31T23:59:59.999999Z');
});

it('does not display invalid dates as valid audit times', () => {
  for (const invalid of [null, '2026-02-29T12:00:00Z', '2026-12-21T00:00:00.1234567Z']) {
    strictEqual(formatA10ReviewTime(invalid), 'Review time unavailable');
  }
});
