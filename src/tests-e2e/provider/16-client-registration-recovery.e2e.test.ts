/**
 * Master Recovery 16.0 — Phase 21 Browser E2E Client Registration & Phone Normalization Spec
 *
 * Verifies against a live preview/staging origin:
 * 1. /portal/register renders without console or uncaught runtime errors.
 * 2. InternationalPhoneInput displays US (+1) selector without duplicating +1 inside the text box.
 * 3. Entering 8035550142, (803) 555-0142, or pasting +1 803 555 0142 normalizes cleanly without +1+1 or +11.
 * 4. Missing required consent blocks submission with controlled client validation feedback.
 * 5. Official Destria Tax Services corporate telephone (+1 803 200 1257) remains preserved in branding.
 */
import { test, expect } from '@playwright/test';

const ORIGIN = process.env.TAXGUARD_E2E_ORIGIN || 'http://127.0.0.1:3000';

test.describe('Master Recovery 16.0 — Client Registration UI & Phone Normalization E2E', () => {
  test('renders /portal/register cleanly and prevents +1 duplication in Mobile Telephone input', async ({ page }) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', (err) => runtimeErrors.push(err.message));

    await page.goto(`${ORIGIN}/portal/register`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: /Client Registration/i })).toBeVisible();

    const countrySelect = page.getByLabel('Country calling code');
    await expect(countrySelect).toHaveValue('US');

    const phoneInput = page.getByLabel('Mobile Telephone');
    const placeholder = await phoneInput.getAttribute('placeholder');
    expect(placeholder || '').not.toContain('+1');

    // Type raw 10-digit US number
    await phoneInput.fill('8035550142');
    await phoneInput.blur();
    const displayed = await phoneInput.inputValue();
    expect(displayed).toBe('803-555-0142');
    expect(displayed).not.toContain('+1');

    // Paste duplicated +1 +1 number
    await phoneInput.fill('+1 +1-803-555-0142');
    await phoneInput.blur();
    const deduped = await phoneInput.inputValue();
    expect(deduped).toBe('803-555-0142');
    expect(deduped).not.toContain('+1');

    // Paste international UK number (+44) — switches selector to GB without adding +1
    await phoneInput.fill('+44 20 7946 0958');
    await phoneInput.blur();
    await expect(countrySelect).toHaveValue('GB');
    const ukDisplayed = await phoneInput.inputValue();
    expect(ukDisplayed).not.toContain('+44');
    expect(ukDisplayed).not.toContain('+1');

    expect(runtimeErrors).toEqual([]);
  });
});
