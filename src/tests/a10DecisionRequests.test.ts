import { it, expect } from 'vitest';
import { createA10DecisionRequests } from '../services/aiWorkforceService';

it('preserves a pending A10 request across retries and interleaved advisories', () => {
  let seq = 0;
  const requests = createA10DecisionRequests(() => String(++seq));
  const id = (a = 'a', f = 'v1', d = 'ESCALATE', r = 'Review both uploads') =>
    requests.requestId(a, f, d, r);
  expect(id()).toBe('a10-dec-1');
  expect(id('b')).toBe('a10-dec-2');
  expect(id('a', 'v1', 'ESCALATE', ' Review both uploads ')).toBe('a10-dec-1');
  expect(id('a', 'v2')).toBe('a10-dec-3');
  expect(id('a', 'v2', 'DISMISS')).toBe('a10-dec-4');
  expect(id('a', 'v2', 'DISMISS', 'Confirmed separate records')).toBe('a10-dec-5');
  requests.clear('b');
  expect(id('b')).toBe('a10-dec-6');
  expect(id('a', 'v2', 'DISMISS', 'Confirmed separate records')).toBe('a10-dec-5');
});
