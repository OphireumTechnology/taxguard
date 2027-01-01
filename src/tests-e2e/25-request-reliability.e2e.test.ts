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
const loseOneAnswer = async (keys: string[], path = '**/api/billing/clients/*/invoices') => {
  let lost = false;
  await mgr.page.route(path, async (route: Route) => {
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

it('an internal note whose answer was lost is stored once when it is sent again; a changed text is refused first', async () => {
  const { page } = mgr, keys: string[] = [], text = `Synthetic lost note ${Date.now()}`;
  const stored = async () => ((await api(token, 'GET', `/api/practice/clients/${C}`)).body.notes as Array<{ body: string }>).map(n => n.body).filter(b => b.startsWith(text));
  await openModule(page, 'Clients & Engagements'); await page.getByRole('row').filter({ hasText: C }).getByRole('button').first().click();
  const note = page.getByLabel('Internal note (staff only, cannot be edited)'), add = () => page.getByRole('button', { name: 'Add note' }).click();
  await note.fill(text); await loseOneAnswer(keys, '**/api/practice/clients/*/notes');
  await add(); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor(); expect(await stored()).toEqual([text]);
  await add(); await sees(page, 'Note added.'); expect(await stored()).toEqual([text]); expect(keys[0]).toBeTruthy(); expect(keys[1]).toBe(keys[0]);
  await page.unrouteAll({ behavior: 'wait' }); await loseOneAnswer(keys, '**/api/practice/clients/*/notes');
  await note.fill(text + ' two'); await add(); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  await note.fill(text + ' three'); await add(); await sees(page, /earlier attempt was already recorded/); expect((await stored()).sort()).toEqual([text, text + ' two']);
  await note.fill(text + ' three'); await add(); await sees(page, 'Note added.'); expect((await stored()).sort()).toEqual([text, text + ' three', text + ' two']); expect(keys[4]).not.toBe(keys[3]);
});

it('a case note whose answer was lost is stored once when it is sent again', async () => {
  const { page } = mgr, keys: string[] = [], text = `Synthetic lost case note ${Date.now()}`;
  const queue = async () => (await api(token, 'GET', '/api/cases')).body.items as Array<{ caseId: string; clientId: string }>;
  if (!(await queue()).length) { // this file on its own: no earlier suite has made a case
    const engagement = (await api(token, 'GET', `/api/practice/clients/${C}`)).body.engagements.find((e: any) => e.status === 'active');
    expect((await api(token, 'POST', '/api/cases', { clientId: C, engagementId: engagement.engagementId, taxYear: engagement.taxYears[0].taxYear, returnFamily: '1040' })).status).toBeLessThan(300);
  }
  const own = (await queue())[0];
  const stored = async () => ((await api(token, 'GET', `/api/cases/${own.caseId}`)).body.notes as Array<{ body: string }>).filter(n => n.body === text).length;
  await openModule(page, 'Case Workflow'); await page.getByRole('button', { name: own.caseId.slice(0, 16) }).first().click();
  await page.getByLabel('New note').fill(text); await loseOneAnswer(keys, '**/api/cases/*/notes');
  const add = () => page.getByRole('form', { name: 'Add a case note' }).getByRole('button').click();
  await add(); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor(); expect(await stored()).toBe(1);
  await add(); await sees(page, 'Note added.'); expect(await stored()).toBe(1); expect(keys[0]).toBeTruthy(); expect(keys[1]).toBe(keys[0]);
});

it('a change that is never answered does not block the screen for ever, and is not sent again by itself', async () => {
  const { page } = mgr; let sent = 0; await openModule(page, 'Billing'); await openBilling(C);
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
