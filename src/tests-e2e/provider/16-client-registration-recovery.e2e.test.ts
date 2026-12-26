/**
 * Master Recovery 16.0, Phase 21: browser E2E for client registration and phone normalization.
 *
 * Verifies against the E2E server started by scripts/e2e/run-e2e.mjs (loopback only, synthetic input, nothing submitted):
 * 1. /portal/register renders without uncaught runtime errors.
 * 2. The international phone input shows the US (+1) selector without putting +1 inside the text box.
 * 3. A raw 10-digit number and a pasted duplicated "+1 +1" number normalize cleanly, without +1+1 or +11.
 * 4. Pasting an international (+44) number switches the selector to GB and adds no +1.
 *
 * Ported on 2026-12-06 from a @playwright/test spec, which the vitest E2E runner could not load
 * ("Playwright Test did not expect test.describe() to be called here"), to this suite's vitest + playwright-core harness.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { closeBrowser, dumpOnFailure, newSession, ORIGIN, realErrors, type Session } from '../helpers';

let s: Session | undefined;
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); await s?.context.close(); s = undefined; });
afterAll(closeBrowser);

describe('Master Recovery 16.0: client registration UI and phone normalization', () => {
  it('renders /portal/register cleanly and prevents +1 duplication in the Mobile Telephone input', async () => {
    s = await newSession();
    const { page } = s;
    await page.goto(`${ORIGIN}/portal/register`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /Client Registration/i }).first().waitFor();

    const countrySelect = page.getByLabel('Country calling code');
    expect(await countrySelect.inputValue()).toBe('US');

    const phoneInput = page.getByLabel('Mobile Telephone');
    expect((await phoneInput.getAttribute('placeholder')) || '').not.toContain('+1');

    // A raw 10-digit US number.
    await phoneInput.fill('8035550142');
    await phoneInput.blur();
    const displayed = await phoneInput.inputValue();
    expect(displayed).toBe('803-555-0142');
    expect(displayed).not.toContain('+1');

    // A pasted, duplicated +1 +1 number.
    await phoneInput.fill('+1 +1-803-555-0142');
    await phoneInput.blur();
    const deduped = await phoneInput.inputValue();
    expect(deduped).toBe('803-555-0142');
    expect(deduped).not.toContain('+1');

    // A pasted international UK number (+44) switches the selector to GB without adding +1.
    await phoneInput.fill('+44 20 7946 0958');
    await phoneInput.blur();
    await expect.poll(() => countrySelect.inputValue()).toBe('GB');
    const ukDisplayed = await phoneInput.inputValue();
    expect(ukDisplayed).not.toContain('+44');
    expect(ukDisplayed).not.toContain('+1');

    expect(realErrors(s)).toEqual([]);
  });
});
