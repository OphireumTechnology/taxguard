import { it } from 'vitest';
import { strictEqual } from 'node:assert';
import { validA10Principal, uniqueA10ReviewHistory } from '../shared/a10ReviewHistory';

for (const hidden of ['\u034f', '\ufe0f', '\u3164', '\u{e0100}']) {
  it('rejects invisible A10 identity variants U+' + hidden.codePointAt(0)?.toString(16), () => {
    const variant = 'maker' + hidden;
    strictEqual(validA10Principal(variant), false);
    const entry = { advisory: { advisory_id: 'adv', job_id: 'job' }, decisions: [{ decision_id: 'decision' }] };
    for (const key of ['job_id', 'advisory_id']) {
      strictEqual(uniqueA10ReviewHistory([{ ...entry, advisory: { ...entry.advisory, [key]: variant } }]), false);
    }
    strictEqual(uniqueA10ReviewHistory([{ ...entry, decisions: [{ decision_id: variant }] }]), false);
  });
}

it('accepts ordinary multilingual A10 identities and distinct history records', () => {
  strictEqual(validA10Principal('José-李'), true);
  strictEqual(uniqueA10ReviewHistory([
    { advisory: { advisory_id: 'one', job_id: null }, decisions: [] },
    { advisory: { advisory_id: 'two', job_id: 'job' }, decisions: [{ decision_id: 'decision' }] },
  ]), true);
});
