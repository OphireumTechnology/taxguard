import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repeatedRequestKey } from '../hooks/repeatedRequestKey';

// A click after a lost answer is the same request; anything else is a new one.
describe('the key of a request that may be sent again', () => {
  const refusal = (status: number) => Object.assign(new Error('synthetic'), { status });
  it('stays while the answer is missing or the server failed', () => {
    const k = repeatedRequestKey(), first = k.keyFor(['A01', { a: 1 }]); expect(first).toMatch(/^[0-9a-f-]{36}$/);
    k.failed(new TypeError('Failed to fetch')); expect(k.keyFor(['A01', { a: 1 }])).toBe(first); k.failed(refusal(503)); expect(k.keyFor(['A01', { a: 1 }])).toBe(first); k.failed(null); expect(k.keyFor(['A01', { a: 1 }])).toBe(first);
  });
  it('is new for other content, after a confirmed answer and after a clear refusal', () => {
    const k = repeatedRequestKey(), first = k.keyFor('one'), other = k.keyFor('two'); expect(other).not.toBe(first); expect(k.keyFor('one')).not.toBe(first);
    const before = k.keyFor('one'); k.confirmed(); const next = k.keyFor('one'); expect(next).not.toBe(before); k.failed(refusal(409)); expect(k.keyFor('one')).not.toBe(next);
  });
  it('is used by both screens that run agents', () => {
    for (const file of ['src/components/workspace/CaseAiWorkforcePanel.tsx', 'src/components/admin/AiWorkforceMatrixView.tsx']) {
      const text = fs.readFileSync(file, 'utf8'); for (const part of ['idempotency_key: requestKey.keyFor(', 'requestKey.confirmed()', 'requestKey.failed(error)']) expect(text, `${file} ${part}`).toContain(part);
    }
  });
});
