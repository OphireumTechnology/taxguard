import type { Route } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { api, C, closeBrowser, dumpOnFailure, loaded, openModule, sees, staffLogin, UNASSIGNED_CLIENT, type Session } from './helpers';

// What a person sees when an answer is lost, never comes, or says that the session is over. The requests are real and
// reach the real server; only the way back is cut in the browser. Synthetic data only.
let mgr: Session, token = '';
beforeAll(async () => { mgr = await staffLogin('e2e-mgr'); token = (await mgr.page.evaluate(() => localStorage.getItem('artax_session_token')))!; });
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); await mgr.page.unrouteAll({ behavior: 'ignoreErrors' }); });
afterAll(closeBrowser);

const invoices = async (client: string) => ((await api(token, 'GET', `/api/billing/clients/${client}/invoices`)).body.items as Array<{ dueDate: string }>).map(i => i.dueDate);
const openBilling = async (client: string) => {
  await mgr.page.getByLabel('Client identifier').fill(client); await mgr.page.getByRole('button', { name: 'Open client billing' }).click();
  await mgr.page.getByLabel('New invoice due date').waitFor(); await loaded(mgr);
};
const create = async (due: string) => { await mgr.page.getByLabel('New invoice due date').fill(due); await mgr.page.getByRole('button', { name: 'Create draft invoice' }).click(); };
/** The server saves the change; its answer never reaches the browser. */
const loseOneAnswer = async (keys: string[]) => {
  let lost = false;
  await mgr.page.route('**/api/billing/clients/*/invoices', async (route: Route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']);
    if (lost) return route.continue();
    lost = true; expect((await route.fetch()).status()).toBe(201); await route.abort('connectionreset');
  });
};

it('an invoice whose answer was lost is stored once when it is sent again, and never blocks the next client', async () => {
  const { page } = mgr, keys: string[] = []; await openModule(page, 'Billing'); await openBilling(C);
  const before = (await invoices(C)).length, other = (await invoices(UNASSIGNED_CLIENT)).length; await loseOneAnswer(keys);
  await create('2027-03-01'); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  expect((await invoices(C)).length).toBe(before + 1); // it was saved
  await create('2027-03-01'); await sees(page, 'Draft invoice created.');
  expect((await invoices(C)).length).toBe(before + 1); expect(keys[1]).toBe(keys[0]);
  await page.unrouteAll({ behavior: 'wait' }); await loseOneAnswer(keys);
  await create('2027-03-02'); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  await openBilling(UNASSIGNED_CLIENT); await create('2027-03-03'); await sees(page, 'Draft invoice created.');
  expect((await invoices(UNASSIGNED_CLIENT)).length).toBe(other + 1); expect(keys[3]).not.toBe(keys[2]);
  // Back at the first client the open attempt still has its own key: sent again, it is still stored once.
  await openBilling(C); await create('2027-03-02'); await sees(page, 'Draft invoice created.');
  expect((await invoices(C)).length).toBe(before + 2); expect(keys[4]).toBe(keys[2]);
});

it('other values after a lost answer: the person is told, sees the saved invoice, and can go on', async () => {
  const { page } = mgr; await openBilling(C); const before = (await invoices(C)).length; await loseOneAnswer([]);
  await create('2027-04-01'); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  await create('2027-04-02'); await sees(page, /earlier attempt was already recorded/); await sees(page, /due 2027-04-01/);
  expect((await invoices(C)).length).toBe(before + 1);
  await create('2027-04-02'); await sees(page, 'Draft invoice created.'); expect((await invoices(C)).length).toBe(before + 2);
});

it('a change that is never answered does not block the screen for ever, and is not sent again by itself', async () => {
  const { page } = mgr; let sent = 0; await openBilling(C);
  await page.route('**/api/billing/clients/*/invoices', async route => { if (route.request().method() === 'POST') sent++; else await route.continue(); });
  await page.clock.install(); await create('2027-05-01');
  const button = page.getByRole('button', { name: 'Create draft invoice' }); expect(await button.isDisabled()).toBe(true);
  await page.clock.fastForward(179_000); expect(await button.isDisabled()).toBe(true);
  await page.clock.fastForward(2_000); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  expect(await button.isEnabled()).toBe(true); expect(sent).toBe(1);
});

it('a session that the server has ended is ended on the screen: the client data leaves and the sign-in page opens', async () => {
  const s = await staffLogin('e2e-mgr2'), { page } = s; await openModule(page, 'Billing');
  await page.getByLabel('Client identifier').fill(C); await page.getByRole('button', { name: 'Open client billing' }).click(); await page.getByLabel('New invoice due date').waitFor(); await loaded(s);
  const own = (await page.evaluate(() => localStorage.getItem('artax_session_token')))!;
  expect((await api(own, 'POST', '/api/auth/logout')).status).toBeLessThan(300);
  await page.getByRole('button', { name: 'Open client billing' }).click();
  await page.waitForURL('**/staff/login'); await page.getByLabel('Staff Work Email', { exact: true }).waitFor();
  expect(await page.locator('body').innerText()).not.toContain('Create draft invoice');
  expect(await page.evaluate(() => [localStorage.getItem('artax_session_token'), sessionStorage.getItem('artax_session_token')])).toEqual([null, null]);
  await s.context.close();
});
