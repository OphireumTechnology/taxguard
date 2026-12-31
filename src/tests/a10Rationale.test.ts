import { it } from 'vitest';
import { strictEqual } from 'node:assert';
import { validA10Actions, prepareA10Rationale, prepareWorkforceRationale, validA10Rationale } from '../shared/a10ReviewHistory';

it('rejects invisible padding, repeated whitespace and symbol-only explanations', () => {
  for (const value of ['OK' + '\u200b'.repeat(12), 'OK          yes', '..........', '😀😀😀😀😀A', null, 42]) {
    strictEqual(validA10Rationale(value), false);
  }
});

it('rejects controls and broken Unicode even with a long explanation', () => {
  for (const suffix of ['\0', '\u202e', '\u2066', '\ud800']) {
    strictEqual(validA10Rationale('Duplicate confirmed' + suffix), false);
  }
});

it('accepts multiline and multilingual review text within raw storage limits', () => {
  strictEqual(validA10Rationale('Résumé checked\r\n\tEvidence matches'), true);
  strictEqual(validA10Rationale('確認した書類が一致しました'), true);
  strictEqual(validA10Rationale('a'.repeat(10)), true);
  strictEqual(validA10Rationale('a'.repeat(9)), false);
  strictEqual(validA10Rationale('a'.repeat(2000)), true);
  strictEqual(validA10Rationale('a'.repeat(2000) + ' '), false);
});

it('keeps the submitted draft stable across retries without rewriting internal whitespace', () => {
  const draft = '  Evidence  matches document 42  ';
  const submitted = prepareA10Rationale(draft);
  strictEqual(submitted, 'Evidence  matches document 42');
  strictEqual(prepareA10Rationale(submitted), submitted);
});

it('blocks unusable drafts before allocating a decision request', () => {
  for (const draft of [undefined, '', 'OK' + '\u200b'.repeat(12), 'OK          yes', 'a'.repeat(2000) + ' ']) {
    strictEqual(prepareA10Rationale(draft), null);
  }
});

it('applies A10 validation at the workforce decision boundary', () => {
  for (const draft of ['..........', 'OK' + '\u200b'.repeat(12), 'Evidence matches\0'])
    strictEqual(prepareWorkforceRationale('A10', draft), null);
  const draft = 'Resume\u0301 checked twice';
  strictEqual(prepareWorkforceRationale('A10', draft), draft);
});

it('does not count combining mark padding toward the review minimum', () => {
  const padded = 'OK' + '\u0301'.repeat(10);
  strictEqual(validA10Rationale(padded), false);
  strictEqual(prepareA10Rationale(padded), null);
});

it('validates the actual A10 decision list without invoking substituted readers', () => {
  const forged = Object.defineProperty(['APPROVE'], Symbol.iterator, {
    value: function* () { yield 'DISMISS'; },
  });
  strictEqual(validA10Actions(forged), false);
  const getter = Object.defineProperty(['DISMISS'], 0, {
    get() { throw new Error('unexpected action read'); },
  });
  strictEqual(validA10Actions(getter), false);
});

it('accepts frozen decision subsets and rejects unknown, repeated or missing actions', () => {
  strictEqual(validA10Actions(Object.freeze(['ESCALATE', 'RETURN_FOR_CORRECTION'])), true);
  for (const list of [[], Array(1), ['APPROVE'], ['DISMISS', 'DISMISS'], ['ACKNOWLEDGE', null]])
    strictEqual(validA10Actions(list), false);
});

it('collapses whitespace separated by standalone marks before counting readable text', () => {
  const draft = 'OK' + ' \u0301'.repeat(10) + ' yes';
  strictEqual(validA10Rationale(draft), false);
  strictEqual(prepareWorkforceRationale('A10', draft), null);
});

it('rejects directional controls and disallowed controls before trimming the draft', () => {
  for (const control of ['\u061c', '\u200e', '\u200f', '\v', '\f']) {
    const draft = control + 'Evidence checked twice';
    strictEqual(validA10Rationale(draft), false);
    strictEqual(prepareWorkforceRationale('A10', draft), null);
  }
});

it('retains natural right-to-left review text and exact retry identity', () => {
  const draft = 'تم التحقق من المستندات';
  strictEqual(prepareWorkforceRationale('A10', '\t' + draft + '\n'), draft);
  strictEqual(prepareA10Rationale(draft), draft);
});
