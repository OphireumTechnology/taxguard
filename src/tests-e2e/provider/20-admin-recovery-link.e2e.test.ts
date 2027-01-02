import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { closeBrowser, dumpOnFailure, newSession, ORIGIN, providerControl, providerToken, type Session } from '../helpers';

// The recovery page of administrators with the real sign-in library. The stand-in has no recovery links, so the
// two answers it lacks (/verify and the password change) are given here. As at the provider, a link works once.
const ID = 'd0000000-0000-4000-8000-0000000000e7';
const NEW_PASSWORD = 'Destria-Strong!Admin#2026';
const card = (s: Session) => s.page.getByTestId('admin-password-reset-card');

beforeAll(async () => {
  expect((await providerControl('/e2e/provider-user', { uid: ID, email: `${ID}@example.test`, password: 'Synthetic-recovery-1!', withFactor: false })).status).toBe(200);
});
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(closeBrowser);

async function openLink(saved: 'ok' | 'lost'): Promise<{ s: Session; used: () => number }> {
  const s = await newSession(); const token = await providerToken(ID, { aal: 'aal1' }); let used = 0;
  const user = { id: ID, aud: 'authenticated', email: `${ID}@example.test`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  await s.page.route('**/auth/v1/verify**', r => {
    used++;
    return used === 1
      ? r.fulfill({ json: { access_token: token, refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, user } })
      : r.fulfill({ status: 403, json: { code: 'otp_expired', message: 'Email link is invalid or has expired' } });
  });
  await s.page.route('**/auth/v1/user**', r => r.request().method() !== 'PUT' ? r.fallback() : saved === 'ok' ? r.fulfill({ json: user }) : r.abort());
  await s.page.goto(`${ORIGIN}/admin/reset-password?token_hash=synthetic-once&type=recovery`);
  return { s, used: () => used };
}
async function save(s: Session) {
  for (const field of await s.page.getByTestId('admin-password-reset-form').locator('input').all()) await field.fill(NEW_PASSWORD);
  await s.page.getByTestId('admin-password-reset-form').locator('button[type=submit]').click();
}
const providerStorage = (s: Session) => s.page.evaluate(() => Object.keys(localStorage).filter(k => /^sb-.*-auth-token$/.test(k)));

describe('administrator recovery link', () => {
  it('uses a one-time link once, saves the password and ends the session', async () => {
    const { s, used } = await openLink('ok');
    await s.page.getByTestId('admin-password-reset-form').waitFor();
    expect(used()).toBe(1); expect(new URL(s.page.url()).search).toBe('');
    await save(s);
    await s.page.getByTestId('admin-reset-complete').waitFor();
    expect(await card(s).innerText()).toContain('mandatory MFA'); expect(await providerStorage(s)).toEqual([]);
  });

  it('a connection lost while saving is said plainly and leaves no open session', async () => {
    const { s } = await openLink('lost');
    await s.page.getByTestId('admin-password-reset-form').waitFor();
    await save(s);
    await s.page.getByTestId('admin-reset-invalid').waitFor();
    expect(await card(s).innerText()).toContain('could not be confirmed'); expect(await providerStorage(s)).toEqual([]);
  });

  it('an invented code opens no password form', async () => {
    const s = await newSession();
    await s.page.goto(`${ORIGIN}/admin/reset-password?code=invented`);
    await s.page.getByTestId('admin-reset-invalid').waitFor();
    expect(await s.page.getByTestId('admin-password-reset-form').count()).toBe(0);
  });
});
