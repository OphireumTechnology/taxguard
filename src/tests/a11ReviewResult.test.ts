import { it } from 'vitest';
import { strictEqual, throws } from 'node:assert';
import { a11ReviewResult } from '../services/aiWorkforceService';

const pin = 'a'.repeat(64);
const preview = { human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
  linkedCount: 1, reviewBlocker: null, reviewFingerprint: pin };
it('only enables save for a single eligible link', () => {
  strictEqual(a11ReviewResult(preview).pin, pin);
  strictEqual(a11ReviewResult({ ...preview, reviewBlocker: 'PREPARER_REQUIRED' }).pin, null);
  strictEqual(a11ReviewResult({ ...preview, linkedCount: 0 }).pin, null);
  throws(() => a11ReviewResult({ ...preview, authoritative_mutation: true }));
});
it('requires a matching snapshot receipt and clears save eligibility', () => {
  const receipt = { ...preview, advisoryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
  throws(() => a11ReviewResult(preview, pin));
  throws(() => a11ReviewResult(receipt, 'b'.repeat(64)));
  strictEqual(a11ReviewResult(receipt, pin).pin, null);
});
