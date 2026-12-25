import type { Route } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { api, apiLogin, C, closeBrowser, dumpOnFailure, loaded, openModule, sees, sessionWithToken, staffLogin, UNASSIGNED_CLIENT, type Session } from './helpers';

// A slow answer about one client must never appear under the client opened after it, and a list that could not be
// loaded must not look like an empty one. The answers are held back in the browser; the server is the real one.
let mgr: Session; let token = '';
beforeAll(async () => { mgr = await staffLogin('e2e-mgr'); token = (await mgr.page.evaluate(() => localStorage.getItem('artax_session_token')))!; });
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(closeBrowser);

/** Holds every matching request until `release` is called. */
async function hold(pattern: string, answer: (route: Route) => Promise<void> = route => route.continue()) {
  let release!: () => void; const gate = new Promise<void>(r => { release = r; });
  await mgr.page.route(pattern, async route => { await gate; await answer(route); });
  return release;
}
const json = (body: unknown) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

it('billing: a late answer for the first client is dropped, and a new invoice belongs to the opened client', async () => {
  const { page } = mgr;
  expect((await api(token, 'POST', '/api/billing/catalog', { serviceCode: 'LATE-1', name: 'Synthetic late answer service', category: 'ADVISORY', billingMethod: 'FLAT_FEE', baseFee: '10.00' })).status).toBeLessThan(300);
  const invoice = await api(token, 'POST', `/api/billing/clients/${C}/invoices`, { dueDate: '2026-12-31' });
  expect((await api(token, 'POST', `/api/billing/clients/${C}/invoices/${invoice.body.invoiceId}/lines`, { serviceCode: 'LATE-1', quantity: '1' })).status).toBeLessThan(300);
  await openModule(page, 'Billing'); await loaded(mgr);
  const field = page.getByLabel('Client identifier'), open = page.getByRole('button', { name: 'Open client billing' });
  const release = await hold(`**/api/billing/clients/${C}/invoice-pages**`);
  await field.fill(C); await open.click();
  await field.fill(UNASSIGNED_CLIENT); await open.click();
  await page.getByRole('button', { name: 'Create draft invoice' }).waitFor();
  const late = page.waitForResponse(r => r.url().includes(`/clients/${C}/invoice-pages`));
  release(); await late; await loaded(mgr);
  expect(await page.getByRole('button', { name: 'Submit for approval' }).count()).toBe(0);
  await page.unroute(`**/api/billing/clients/${C}/invoice-pages**`);

  // The first client is open again. A number that is only typed changes nothing.
  await field.fill(C); await open.click();
  await page.getByRole('button', { name: 'Submit for approval' }).first().waitFor();
  await field.fill(UNASSIGNED_CLIENT);
  await page.getByLabel('New invoice due date').fill('2026-12-31');
  const [sent] = await Promise.all([page.waitForRequest(r => r.method() === 'POST' && /\/api\/billing\/clients\/[^/]+\/invoices$/.test(r.url())), page.getByRole('button', { name: 'Create draft invoice' }).click()]);
  expect(new URL(sent.url()).pathname).toBe(`/api/billing/clients/${C}/invoices`);
  await sees(page, 'Draft invoice created.');
});

it('billing: a price list that cannot be loaded is not shown as empty', async () => {
  const { page } = mgr;
  await page.route('**/api/billing/catalog', route => route.abort());
  await openModule(page, 'Document Requests'); await openModule(page, 'Billing');
  await sees(page, 'The price list could not be loaded.');
  expect(await page.getByText('No services yet').count()).toBe(0);
  await page.unroute('**/api/billing/catalog');
  await page.getByRole('button', { name: 'Retry loading' }).click();
  await page.getByRole('list', { name: 'Price list' }).waitFor();
  expect(await page.getByText('could not be loaded').count()).toBe(0);
});

it('document requests: a late answer for the first client is dropped', async () => {
  const { page } = mgr; const TITLE = 'Synthetic late request of the first client';
  await openModule(page, 'Document Requests'); await loaded(mgr);
  const url = `**/api/vault/clients/${C}/requests`;
  const release = await hold(url, json({ items: [{ requestId: 'late', clientId: C, title: TITLE, taxYear: 2025, category: 'other', required: true, dueDate: null, status: 'OPEN', documents: [], rowVersion: 1 }] }));
  const field = page.getByLabel('Client identifier'), open = page.getByRole('button', { name: 'Open client requests' });
  await field.fill(C); await open.click();
  await field.fill(UNASSIGNED_CLIENT); await open.click();
  await sees(page, `No requests for ${UNASSIGNED_CLIENT}.`);
  const late = page.waitForResponse(r => r.url().endsWith(`/clients/${C}/requests`));
  release(); await late; await loaded(mgr);
  expect(await page.getByText(TITLE).count()).toBe(0);
  expect(await page.getByText(`No requests for ${UNASSIGNED_CLIENT}.`).count()).toBe(1);
  await page.unroute(url);
});

it('onboarding review: the decision form always belongs to the client opened last', async () => {
  const { page } = mgr;
  const view = (clientId: string) => ({ clientId, status: 'SUBMITTED', revision: 1, taxpayerType: 'individual', legalName: `Synthetic ${clientId}`, address: { street: null, city: null, state: null, postalCode: null },
    representative: null, tinType: 'SSN', tinMasked: '***-**-0000', consentVersion: 'v1', consentSigner: 'Synthetic', consentAt: '2026-01-01T00:00:00Z', submittedAt: '2026-01-01T00:00:00Z', decidedAt: null, clientReason: null,
    requirements: { profile: true, tin: true, address: true, representative: true, identityDocument: true, consentAvailable: true }, consent: null, possibleDuplicates: [] });
  await page.route('**/api/stage-one/queue', json({ items: ['late-a', 'late-b'].map(clientId => ({ clientId, legalName: `Synthetic ${clientId}`, submittedAt: '2026-01-01T00:00:00Z', revision: 1, possibleDuplicates: 0, identityDocument: true })) }));
  await page.route('**/api/stage-one/clients/late-b', json(view('late-b')));
  const release = await hold('**/api/stage-one/clients/late-a', json(view('late-a')));
  await openModule(page, 'Onboarding Review');
  await page.getByRole('button', { name: 'Review onboarding for client late-a' }).click();
  await page.getByRole('button', { name: 'Review onboarding for client late-b' }).click();
  await page.getByRole('article', { name: 'Onboarding for client late-b' }).waitFor();
  const late = page.waitForResponse(r => r.url().endsWith('/clients/late-a'));
  release(); await late; await loaded(mgr);
  expect(await page.getByRole('article', { name: 'Onboarding for client late-b' }).count()).toBe(1);
  expect(await page.getByRole('article', { name: 'Onboarding for client late-a' }).count()).toBe(0);
  for (const p of ['**/api/stage-one/queue', '**/api/stage-one/clients/late-b', '**/api/stage-one/clients/late-a']) await page.unroute(p);
});

it('legal requests: when the required statement cannot be loaded, the client is told so and can retry', async () => {
  const s = await sessionWithToken(await apiLogin('e2e-client'), '/portal');
  await s.page.route('**/api/legal-matters/disclaimer', route => route.abort());
  await s.page.getByRole('button', { name: 'Legal Coordination', exact: true }).first().click();
  await sees(s.page, 'The statement you must read before a request could not be loaded.');
  await s.page.unroute('**/api/legal-matters/disclaimer');
  await s.page.getByRole('button', { name: 'Retry loading' }).click();
  await s.page.getByText('could not be loaded').waitFor({ state: 'detached' });
  await s.context.close();
});
