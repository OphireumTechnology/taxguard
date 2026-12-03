import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { api, closeBrowser, newSession, ORIGIN, providerControl } from '../helpers';

afterAll(closeBrowser);

it('requires email confirmation and provisions one durable registration across replay', async () => {
  const email = 'registration-' + randomUUID() + '@example.test';
  const password = randomUUID() + 'Aa9!';
  const signup = async () => {
    const s = await newSession();
    await s.page.goto(ORIGIN + '/portal/register', { waitUntil: 'domcontentloaded' });
    await s.page.getByLabel('First Name *', { exact: true }).fill('Synthetic');
    await s.page.getByLabel('Last Name *', { exact: true }).fill('Registrant');
    await s.page.getByLabel('Email Address *', { exact: true }).fill(email);
    await s.page.getByLabel('Mobile Telephone', { exact: true }).fill('8035550101');
    await s.page.getByLabel('Secure Password *', { exact: true }).fill(password);
    await s.page.getByLabel('Confirm Password *', { exact: true }).fill(password);
    await s.page.getByRole('checkbox').check();
    const response = s.page.waitForResponse(r => new URL(r.url()).pathname === '/auth/v1/signup' && r.request().method() === 'POST');
    await s.page.getByRole('button', { name: 'Register & Begin Onboarding Dossier' }).click();
    expect((await response).status()).toBe(200);
    return s;
  };
  const read = async () => (await providerControl('/e2e/registration-counts', { email })).body;
  const original = await signup();
  expect(await original.page.evaluate(() => localStorage.getItem('artax_session_token'))).toBeNull();
  expect(await read()).toEqual({ provider: 1, identity: 0, membership: 0, client: 0, dossier: 0 });
  const repeat = await signup();
  expect(await read()).toEqual({ provider: 1, identity: 0, membership: 0, client: 0, dossier: 0 });
  await repeat.context.close();
  const confirmed = await providerControl('/e2e/confirm-registration', { email });
  expect(confirmed.status).toBe(200);
  const { callback, accessToken } = confirmed.body;
  expect(new URL(callback).pathname).toBe('/portal/login');
  await original.page.goto(callback, { waitUntil: 'domcontentloaded' });
  await original.page.waitForURL(u => u.pathname === '/portal');
  const token = await original.page.evaluate(() => localStorage.getItem('artax_session_token'));
  expect(token).toBeTruthy();
  const draft = await api(token!, 'GET', '/api/stage-one/me');
  expect(draft.status).toBe(200);
  expect(draft.body).toMatchObject({ status: 'DRAFT', revision: 1 });
  const replay = await api('', 'POST', '/api/auth/supabase-session', { accessToken, portal: 'client' });
  expect(replay.status).toBe(200);
  expect(replay.body.user.clientId).toBe(draft.body.clientId);
  expect(await read()).toEqual({ provider: 1, identity: 1, membership: 1, client: 1, dossier: 1 });
  await original.context.close();
});
