import { it } from 'vitest';
import { strictEqual } from 'node:assert';
import { validA10Rationale } from '../shared/a10ReviewHistory';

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
