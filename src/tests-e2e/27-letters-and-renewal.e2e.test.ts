import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { api, C, closeBrowser, dumpOnFailure, openModule, sees, staffLogin, type Session } from './helpers';

// Letters from tax offices and the next tax year in the browser, against the real server. Synthetic data only.
let mgr: Session, token = '', caseId = '';
beforeAll(async () => {
  mgr = await staffLogin('e2e-mgr'); token = (await mgr.page.evaluate(() => localStorage.getItem('artax_session_token')))!;
  // A year that has ended: the next year of a running or future one cannot be opened yet, and earlier suites make such cases.
  const find = async () => ((await api(token, 'GET', '/api/cases')).body.items as Array<{ caseId: string; clientId: string; taxYear: number }>).find(c => c.clientId === C && c.taxYear < new Date().getFullYear())?.caseId;
  if (!(await find())) { // this file on its own: no earlier suite has made a case
    const past = (y: any) => y.taxYear < new Date().getFullYear();
    const engagement = (await api(token, 'GET', `/api/practice/clients/${C}`)).body.engagements.find((e: any) => e.status === 'active' && e.taxYears.some(past));
    expect((await api(token, 'POST', '/api/cases', { clientId: C, engagementId: engagement.engagementId, taxYear: engagement.taxYears.find(past).taxYear, returnFamily: '1040' })).status).toBeLessThan(300);
  }
  caseId = (await find())!;
});
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); await mgr.page.unrouteAll({ behavior: 'ignoreErrors' }); });
afterAll(closeBrowser);
const letters = async () => (await api(token, 'GET', `/api/cases/${caseId}/notices`)).body.items as Array<{ noticeId: string; noticeCode: string; status: string; version: number }>;

it('a letter whose answer was lost is recorded once, and the person who prepared the outcome cannot close it', async () => {
  const { page } = mgr, keys: string[] = []; await openModule(page, 'Case Workflow'); await page.getByRole('button', { name: caseId.slice(0, 16) }).first().click();
  const region = page.getByRole('region', { name: 'Letters from tax offices' }), form = page.getByRole('form', { name: 'Record a letter' });
  await region.getByText('Record a letter').click();
  await form.getByLabel('Letter code').fill('CP2000'); await form.getByLabel('Date on the letter').fill('2026-02-02'); await form.getByLabel('Date received').fill('2026-02-05');
  await form.getByLabel('Answer due (if any)').fill('2026-03-04'); await form.getByLabel('Amount in the letter (if any)').fill('12.5'); await form.getByLabel('Summary, without taxpayer numbers').fill('Synthetic letter about income');
  let lost = false;
  await page.route('**/api/cases/*/notices', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']); if (lost) return route.continue();
    lost = true; expect((await route.fetch()).status()).toBe(201); await route.abort('connectionreset');
  });
  await form.getByRole('button', { name: 'Record letter' }).click(); await page.getByRole('alert').filter({ hasText: 'did not confirm' }).waitFor();
  await form.getByRole('button', { name: 'Record letter' }).click(); await sees(page, 'Letter recorded.');
  expect(keys[0]).toBeTruthy(); expect(keys[1]).toBe(keys[0]); expect((await letters()).filter(l => l.noticeCode === 'CP2000')).toHaveLength(1);
  await sees(page, /answer due 2026-03-04 · OVERDUE/); await sees(page, /\$12\.50/);
  const steps = page.getByRole('group', { name: 'Steps for CP2000 of 2026-02-02' });
  await steps.getByRole('button', { name: 'Start work' }).click(); await sees(page, 'Work on the letter started.');
  await steps.getByLabel('Outcome').selectOption('RESPONSE_PREPARED'); await steps.getByRole('button', { name: 'Ask for review' }).click(); await sees(page, 'Sent to the reviewer in this practice.');
  await steps.getByLabel('Reason (recorded)').fill('I check my own work'); await steps.getByRole('button', { name: 'Close' }).click();
  await sees(page, /Only the case reviewer or a manager who did not prepare the outcome/); expect((await letters()).find(l => l.noticeCode === 'CP2000')).toMatchObject({ status: 'READY_FOR_REVIEW' });
});

it('the next year opens as a draft, and a proposed item waits for a second person', async () => {
  const { page } = mgr, year = page.getByRole('region', { name: 'Next tax year' });
  const open = await api(token, 'GET', `/api/cases/${caseId}`); expect(open.status).toBe(200);
  await year.getByRole('button', { name: 'Open next year' }).click(); await sees(page, 'The next year is open as a draft engagement.'); await sees(page, new RegExp(`Tax year ${open.body.case.taxYear + 1}: engagement .* \\(draft\\)`));
  const form = page.getByRole('form', { name: 'Propose an item for next year' });
  await form.getByLabel('Description').fill('Synthetic unused loss'); await form.getByLabel('Amount (if any)').fill('abc');
  expect(await form.getByRole('button', { name: 'Propose item' }).isDisabled()).toBe(true);
  await form.getByLabel('Amount (if any)').fill('3,000'); await form.getByRole('button', { name: 'Propose item' }).click(); await sees(page, 'Item proposed.');
  const decision = page.getByRole('group', { name: 'Decision on Synthetic unused loss' });
  await decision.getByLabel('Reason (recorded)').fill('I check my own work'); await decision.getByRole('button', { name: 'Confirm' }).click();
  await sees(page, /Only the case reviewer or a manager who did not propose the item/);
  expect((await api(token, 'GET', `/api/cases/${caseId}/renewal`)).body.renewal.items).toMatchObject([{ status: 'PROPOSED', amountCents: 300000 }]);
});

it('the case file is sealed and compared; a case without files says so', async () => {
  const { page } = mgr, seal = page.getByRole('region', { name: 'Seal of the case file' });
  const before = (await api(token, 'GET', `/api/cases/${caseId}/file-seals`)).body.items.length;
  await seal.getByRole('button', { name: 'Seal the current case file' }).click();
  await page.getByText('The current case file is sealed.').or(page.getByText('This case has no checked documents, workpapers or return versions yet.')).first().waitFor();
  const seals = (await api(token, 'GET', `/api/cases/${caseId}/file-seals`)).body.items;
  if (seals.length) { await seal.getByRole('button', { name: /^Compare with the seal/ }).first().click(); await sees(page, 'Every sealed file is unchanged.'); }
  else expect(before).toBe(0);
});
