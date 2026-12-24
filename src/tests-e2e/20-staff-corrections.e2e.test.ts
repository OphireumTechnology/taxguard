import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { api, apiLogin, C, closeBrowser, dumpOnFailure, openModule, sees, selectByText, staffLogin, type Session } from './helpers';

// Corrections that had a server function but no button: price list, invoice line, team assignment, client type.
// Every permission is still decided by the server and the database. Synthetic data only; the type is set back at the end.
let mgr: Session, token = '', accountant = '';
beforeAll(async () => {
  mgr = await staffLogin('e2e-mgr');
  token = (await mgr.page.evaluate(() => localStorage.getItem('artax_session_token')))!;
  accountant = await apiLogin('e2e-acct');
});
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });
const catalog = async () => (await api(token, 'GET', '/api/billing/catalog')).body.items.find((s: any) => s.serviceCode === 'E2E-CORR');
const detail = async () => (await api(token, 'GET', `/api/practice/clients/${C}`)).body;

describe('staff corrections in the browser', () => {
  it('a manager adds a service, and a new price needs a reason', async () => {
    const { page } = mgr; await openModule(page, 'Billing');
    const form = page.getByRole('form', { name: 'Price list entry' });
    await form.getByLabel('Price list code').fill('e2e-corr'); await form.getByLabel('Price list name').fill('Synthetic correction service');
    await form.getByLabel('Price', { exact: true }).fill('75.00'); await form.getByRole('button', { name: 'Save service' }).click();
    await sees(page, 'Service saved.');
    expect(await catalog()).toMatchObject({ baseFee: '75.00', category: 'INDIVIDUAL_TAX', billingMethod: 'FLAT_FEE' });
    await page.getByRole('button', { name: 'Change Synthetic correction service' }).click();
    await form.getByLabel('Price', { exact: true }).fill('80.00'); await form.getByRole('button', { name: 'Save service' }).click();
    await sees(page, 'Enter a reason of at least 5 characters for the new price.');
    expect((await catalog()).baseFee).toBe('75.00');
    await form.getByLabel('Reason (required for a new price)').fill('Synthetic yearly price change'); await form.getByRole('button', { name: 'Save service' }).click();
    await sees(page, 'Service saved.'); expect((await catalog()).baseFee).toBe('80.00');
    expect((await api(accountant, 'POST', '/api/billing/catalog', { serviceCode: 'E2E-CORR', name: 'Synthetic correction service', category: 'ADVISORY', billingMethod: 'HOURLY', baseFee: '1.00', reason: 'Not allowed for this role' })).status).toBe(403);
    expect((await catalog()).baseFee).toBe('80.00');
  });
  it('a wrong line can be removed from a draft invoice', async () => {
    const { page } = mgr;
    const invoice = (await api(token, 'POST', `/api/billing/clients/${C}/invoices`, { dueDate: '2026-12-31' })).body.invoiceId;
    for (const quantity of ['1', '2']) expect((await api(token, 'POST', `/api/billing/clients/${C}/invoices/${invoice}/lines`, { serviceCode: 'E2E-CORR', quantity })).status).toBeLessThan(300);
    await page.getByLabel('Client identifier').fill(C); await page.getByRole('button', { name: 'Open client billing' }).click();
    const card = page.locator('article', { hasText: 'total $240.00' });
    await card.getByRole('button', { name: /^Remove line 2:/ }).click();
    await sees(page, 'Line removed.');
    const after = (await api(token, 'GET', `/api/billing/clients/${C}/invoices`)).body.items.find((i: any) => i.invoiceId === invoice);
    expect(after).toMatchObject({ status: 'DRAFT', total: '80.00' }); expect(after.lines).toHaveLength(1);
    expect((await api(token, 'POST', `/api/billing/clients/${C}/invoices/${invoice}/void`, { rowVersion: after.rowVersion, note: 'Synthetic test draft' })).status).toBe(200);
  });
  it('a manager ends an assignment with a recorded reason and changes the client type', async () => {
    const { page } = mgr; const before = await detail();
    const engagement = before.engagements.find((e: any) => e.status === 'active');
    expect((await api(token, 'POST', `/api/practice/clients/${C}/engagements/${engagement.engagementId}/team`, { taxYear: engagement.taxYears[0].taxYear, role: 'case_owner', userId: 'e2e-acct', reason: 'Synthetic short assignment' })).status).toBeLessThan(300);
    await openModule(page, 'Clients & Engagements');
    await page.getByRole('button', { name: before.client.name }).first().click();
    await page.getByRole('button', { name: 'End assignment of e2e-acct as case owner' }).click();
    await page.getByLabel('Reason for ending (recorded)').fill('Synthetic work is finished'); await page.getByRole('button', { name: 'Confirm end' }).click();
    await sees(page, 'Assignment ended.');
    const ended = await detail();
    expect(ended.team.some((t: any) => t.role === 'case_owner' && t.userId === 'e2e-acct')).toBe(false);
    expect(ended.team).toHaveLength(before.team.length);
    expect(ended.assignmentHistory.some((h: any) => h.previousUserId === 'e2e-acct' && h.reason === 'Synthetic work is finished')).toBe(true);
    const type = page.getByRole('form', { name: 'Client type' });
    await type.getByLabel('Client type').selectOption('trust'); await type.getByRole('button', { name: 'Save client type' }).click();
    await sees(page, 'Client type saved.'); expect((await detail()).client.clientType).toBe('trust');
    expect((await api(accountant, 'POST', `/api/practice/clients/${C}/type`, { clientType: 'estate' })).status).toBe(403);
    expect((await api(token, 'POST', `/api/practice/clients/${C}/type`, { clientType: before.client.clientType })).status).toBe(200);
  });
});

// Steps the screens asked for without offering them: chart setup, bank import, statement clearing, categories and case notes.
describe('ledger import, workpaper categories and case notes in the browser', () => {
  const Y = 2025; // the bookkeeper is assigned to this year; the suites that need every bank transaction posted have finished
  it('a bookkeeper imports a bank file; a wrong line stops all of it; a repeated file adds nothing', async () => {
    const { page } = await staffLogin('e2e-bk'); await openModule(page, 'Ledger Workspace');
    await page.getByLabel('Authorized client').selectOption(C); await page.getByLabel('Tax year (2022+)').fill(String(Y));
    const form = page.getByRole('form', { name: 'Import bank transactions' });
    await form.waitFor();
    // Alone (without the ledger suite) the client has no accounts yet: the same screen creates them.
    const setup = page.getByRole('form', { name: 'Create the standard chart of accounts' });
    await setup.or(form.locator('option', { hasText: '1010' })).first().waitFor({ state: 'attached' });
    if (await setup.count()) { await setup.getByLabel('Business type').selectOption('1040_SCHED_C'); await setup.getByRole('button', { name: 'Create standard chart' }).click(); await sees(page, 'Standard chart created.'); }
    await selectByText(form.getByLabel('Bank or card account'), '1010');
    const file = (rows: string) => form.getByLabel('CSV file').setInputFiles({ name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount,Reference\n' + rows) });
    const send = form.getByRole('button', { name: 'Import transactions' });
    const good = `${Y}-05-01,"Synthetic import, first",-15.00,imp-1\n${Y}-05-02,Synthetic import second,20,imp-2\n`;
    await file(good + `${Y}-02-31,Synthetic import wrong day,5,imp-3\n`); await send.click();
    await sees(page, 'Nothing was imported.'); await sees(page, 'Transaction 3: the date is not a real day');
    await file(good); await send.click(); await sees(page, '2 imported, 0 already present and skipped, 0 marked as possible duplicates.');
    await page.getByRole('row', { name: /Synthetic import, first/ }).waitFor();
    await file(good); await send.click(); await sees(page, '0 imported, 2 already present and skipped, 0 marked as possible duplicates.');
    await file(`${Y}-05-02,Synthetic import second,20,\n`); await send.click(); await sees(page, '1 imported, 0 already present and skipped, 1 marked as possible duplicates.');
    // The statement of May: tick what is on it, and the variance follows until it can be finalized.
    const recon = page.locator('form', { has: page.getByRole('button', { name: 'Start reconciliation' }) });
    await selectByText(recon.getByLabel('Account'), '1010');
    await recon.getByLabel('Statement start').fill(`${Y}-05-01`); await recon.getByLabel('Statement end').fill(`${Y}-05-31`);
    await recon.getByLabel('Beginning balance').fill('0'); await recon.getByLabel('Ending balance').fill('5');
    await recon.getByRole('button', { name: 'Start reconciliation' }).click(); await sees(page, 'Reconciliation started.');
    const finalize = page.getByRole('button', { name: 'Finalize' }), tick = (name: RegExp) => page.getByRole('checkbox', { name });
    await tick(/Synthetic import, first/).click(); await sees(page, /1 cleared/); expect(await finalize.isDisabled()).toBe(true);
    await tick(/Synthetic import second \$20\.00$/).click(); await sees(page, /2 cleared · variance \$0\.00/);
    await tick(/Synthetic import, first/).click(); await sees(page, 'Transaction no longer cleared.'); await sees(page, /1 cleared/);
    await tick(/Synthetic import, first/).click(); await sees(page, /2 cleared · variance \$0\.00/);
    await finalize.click(); await sees(page, 'Reconciliation finalized.');
  });
  it('a reviewer adds an account, closes it and opens it again', async () => {
    const { page } = await staffLogin('e2e-rev');
    const open = page.getByRole('form', { name: 'Open a client ledger for review' });
    await open.getByLabel('Client identifier').fill(C); await open.getByLabel('Ledger tax year').fill(String(Y)); await open.getByRole('button', { name: 'Open ledger' }).click();
    await page.getByText('Chart of accounts', { exact: true }).click();
    const form = page.getByRole('form', { name: 'Add an account' });
    for (const answer of ['Account added.', 'That account number is already used for this client.']) {
      await form.getByLabel('Account number').fill('7999'); await form.getByLabel('Account name').fill('Synthetic extra costs');
      await form.getByLabel('Account type').selectOption('EXPENSE'); await form.getByLabel('Account group').selectOption('OFFICE_SUPPLIES');
      await form.getByRole('button', { name: 'Add account' }).click(); await sees(page, answer);
    }
    await page.getByRole('button', { name: 'Close account 7999' }).click(); await sees(page, 'Account closed.');
    await page.getByRole('button', { name: 'Reopen account 7999' }).click(); await sees(page, 'Account reopened.');
    await page.getByRole('button', { name: 'Close account 7999' }).waitFor();
  });
  it('an administrator defines a workpaper category; other staff cannot', async () => {
    const { page } = await staffLogin('e2e-admin'); await page.getByRole('button', { name: 'Workpaper Categories' }).click();
    const admin = (await page.evaluate(() => localStorage.getItem('artax_session_token')))!;
    await page.getByLabel('Categories for return family').selectOption('709');
    await sees(page, 'No categories are defined for 709.');
    const form = page.getByRole('form', { name: 'Book-to-tax category' });
    for (const name of ['Synthetic first name', 'Synthetic later name']) {
      await form.getByLabel('Category code').fill('syn_cat'); await form.getByLabel('Category name').fill(name); await form.getByRole('button', { name: 'Save category' }).click();
      await sees(page, `SYN_CAT · ${name}`);
    }
    const denied = await api(accountant, 'POST', '/api/book-to-tax/categories', { returnFamily: '709', categoryCode: 'SYN_CAT', label: 'Not allowed' });
    expect(denied.status).toBeGreaterThanOrEqual(400); expect(denied.body.code).toBe('B2T_MANAGER_REQUIRED');
    expect((await api(admin, 'GET', '/api/book-to-tax/categories/709')).body.items).toEqual([expect.objectContaining({ categoryCode: 'SYN_CAT', label: 'Synthetic later name' })]);
  });
  it('a case note is kept with its author and shown again', async () => {
    const { page } = mgr; const cases = (await api(token, 'GET', '/api/cases')).body.items;
    const target = cases.find((x: any) => x.clientId === C) ?? { caseId: (await createCase()) };
    await openModule(page, 'Case Workflow'); await page.getByRole('button', { name: target.caseId.slice(0, 8) }).first().click();
    const form = page.getByRole('form', { name: 'Add a case note' });
    expect(await form.getByRole('button', { name: 'Add note' }).isDisabled()).toBe(true);
    await form.getByLabel('New note').fill('Synthetic internal note'); await form.getByRole('button', { name: 'Add note' }).click();
    await sees(page, 'Note added.'); await sees(page, /Synthetic internal note — e2e-mgr/);
    expect(await form.getByLabel('New note').inputValue()).toBe('');
    expect((await api(token, 'GET', `/api/cases/${target.caseId}`)).body.notes[0]).toMatchObject({ body: 'Synthetic internal note', authorUid: 'e2e-mgr' });
  });
});
async function createCase() {
  const engagement = (await detail()).engagements.find((e: any) => e.status === 'active');
  const created = await api(token, 'POST', '/api/cases', { clientId: C, engagementId: engagement.engagementId, taxYear: engagement.taxYears[0].taxYear, returnFamily: '1040' });
  expect(created.status).toBeLessThan(300); return created.body.caseId as string;
}
