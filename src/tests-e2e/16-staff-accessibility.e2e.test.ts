import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { SANDBOX_SUCCESS_CARD } from '../server/taxguard/billing/billingStore';
import { api, apiLogin, C, closeBrowser, dumpOnFailure, ensureStaffed, loaded, newSession, openModule, staffLogin } from './helpers';
import { auditAccessibility } from './a11yAudit';

/**
 * Ensures the synthetic client has at least one paid invoice with a refundable payment so
 * this accessibility suite can run standalone without relying on 02-practice-documents-billing.
 * Uses only the real maker-checker billing API with synthetic users; never alters assertions.
 */
async function ensureRefundablePayment() {
  const mgrToken = await apiLogin('e2e-mgr');
  const existing = await api(mgrToken, 'GET', `/api/billing/clients/${C}/invoices`);
  const hasRefundable = (existing.body?.items ?? []).some((i: any) =>
    (i.payments ?? []).some((p: any) => Number(p.amount ?? 0) > Number(p.refundedAmount ?? 0)),
  );
  if (hasRefundable) return;
  await ensureStaffed(mgrToken);
  const catalog = await api(mgrToken, 'POST', '/api/billing/catalog', {
    serviceCode: 'IND-1040-A11Y',
    name: 'Individual return (synthetic a11y)',
    category: 'INDIVIDUAL_TAX',
    billingMethod: 'FLAT_FEE',
    baseFee: '250.00',
  }, 'e2e-a11y-catalog');
  if (catalog.status >= 400 && catalog.body?.code !== 'DUPLICATE_SERVICE_CODE') {
    throw new Error(`failed to seed synthetic catalog item: ${catalog.status} ${catalog.body?.code || ''}`);
  }
  const acctToken = await apiLogin('e2e-acct');
  const created = await api(acctToken, 'POST', `/api/billing/clients/${C}/invoices`, { dueDate: '2026-12-31' }, 'e2e-a11y-invoice');
  expect(created.status).toBe(201);
  const invoiceId = created.body.invoiceId;
  const lined = await api(acctToken, 'POST', `/api/billing/clients/${C}/invoices/${invoiceId}/lines`, { serviceCode: 'IND-1040-A11Y', quantity: '1' }, 'e2e-a11y-line');
  expect(lined.status).toBeLessThan(300);
  const submitted = await api(acctToken, 'POST', `/api/billing/clients/${C}/invoices/${invoiceId}/submit`, { rowVersion: lined.body.rowVersion }, 'e2e-a11y-submit');
  expect(submitted.body.status).toBe('PENDING_APPROVAL');
  const approved = await api(mgrToken, 'POST', `/api/billing/clients/${C}/invoices/${invoiceId}/approve`, { rowVersion: submitted.body.rowVersion }, 'e2e-a11y-approve');
  expect(approved.body.status).toBe('ISSUED');
  const clientToken = await apiLogin('e2e-client');
  const paid = await api(clientToken, 'POST', `/api/billing/clients/${C}/invoices/${invoiceId}/pay-sandbox`, { amount: '250.00', testCard: SANDBOX_SUCCESS_CARD }, 'e2e-a11y-pay');
  expect(paid.status).toBeLessThan(300);
}

// Automated accessibility regressions for staff workspaces (client portal navigation and named controls are
// covered separately by the Phase 12C suite). These checks catch what automation can see; they do not
// establish WCAG conformance, which requires manual assistive-technology testing and acceptance.
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });

describe('automated accessibility audit', () => {
  it('detects each defect class it claims to check (self-test on a synthetic page)', async () => {
    const s = await newSession();
    await s.page.setContent(`<main><button></button><input type="text"><label>Named<input type="text"></label>
      <span id="dup">a</span><span id="dup">b</span><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="5" height="5">
      <a href="#x" tabindex="3">Positive</a><button aria-label="Named icon"></button><div hidden><button></button></div></main>`);
    const rules = (await auditAccessibility(s.page)).map(f => f.rule).sort();
    expect(rules).toEqual(['control-without-name', 'duplicate-id', 'field-without-label', 'image-without-alt', 'positive-tabindex']);
    await s.context.close();
  });

  const plan: Array<[string, string[]]> = [
    ['e2e-mgr', ['Clients & Engagements', 'Case Workflow', 'Document Review', 'Document Requests', 'Billing', 'Appointments', 'Consultation Requests', 'Reassignment Requests', 'Tax Rules',
      'Workload', 'Team Capacity', 'SLA & Escalations']],
    ['e2e-bk', ['Ledger Workspace', 'Transactions']],
    ['e2e-admin', ['Compliance Audit Log', 'Durable Job Queue', 'Global Practice Search', 'Caseload & Tasks']],
    ['e2e-acct', []],
    ['e2e-rev', []],
  ];
  for (const [who, modules] of plan) {
    it(`finds no unnamed controls, unlabelled fields, duplicate IDs, unlabelled images or positive tabindex for ${who}`, async () => {
      const s = await staffLogin(who);
      expect(await auditAccessibility(s.page), `${who} home`).toEqual([]);
      for (const m of modules) {
        await openModule(s.page, m);
        await loaded(s);
        expect(await auditAccessibility(s.page), `${who} ${m}`).toEqual([]);
      }
      await s.context.close();
    });
  }
});

describe('automated accessibility audit of expanded forms and views', () => {
  // Collapsed disclosures and unapplied filters hide their controls, so the module audit above cannot see them.
  it('finds no defects in the Tax Rules authoring forms once expanded', async () => {
    const s = await staffLogin('e2e-mgr');
    await openModule(s.page, 'Tax Rules');
    const panel = s.page.locator('section', { has: s.page.getByRole('heading', { name: 'Tax Rules', exact: true }) });
    for (const summary of ['Register a source', 'Draft a rule set']) {
      await panel.getByText(summary, { exact: true }).click();
      await panel.getByRole('form', { name: summary }).waitFor();
    }
    expect(await auditAccessibility(s.page), 'manager Tax Rules, forms expanded').toEqual([]);
    await s.context.close();
  });

  it('finds no defects in the practice operations panel with search results, or in an open task reassignment form', async () => {
    const acct = await staffLogin('e2e-acct');
    await acct.page.locator('[aria-label="Workload counts"]').waitFor();
    await acct.page.getByLabel('Search clients, cases, tasks and document requests').fill(C);
    await acct.page.getByRole('button', { name: 'Search', exact: true }).click();
    await acct.page.getByText(/match|No records you may see match/).first().waitFor();
    expect(await auditAccessibility(acct.page), 'accountant practice operations with results').toEqual([]);
    await acct.context.close();
    const mgr = await staffLogin('e2e-mgr');
    await openModule(mgr.page, 'Clients & Engagements');
    await mgr.page.getByRole('button', { name: /Synthetic Client One/ }).click();
    const reassign = mgr.page.getByRole('button', { name: 'Reassign', exact: true }).first();
    if (await reassign.count()) {
      await reassign.click();
      await mgr.page.getByRole('form', { name: /^Reassign / }).waitFor();
    }
    expect(await auditAccessibility(mgr.page), 'manager client detail with a reassignment form').toEqual([]);
    await mgr.context.close();
  });

  it('finds no defects in the audit center security view', async () => {
    const s = await staffLogin('e2e-admin');
    await openModule(s.page, 'Compliance Audit Log');
    const center = s.page.getByRole('region', { name: 'Audit center' });
    const filters = center.getByRole('form', { name: 'Audit filters' });
    await filters.getByLabel(/Security events only/).check();
    await filters.getByRole('button', { name: 'Apply filters' }).click();
    await center.getByRole('region', { name: 'Security event volume' }).waitFor();
    await loaded(s);
    expect(await auditAccessibility(s.page), 'administrator security view').toEqual([]);
    await s.context.close();
  });
});

describe('keyboard and focus in the staff billing workspace', () => {
  it('opens and cancels a refund entirely by keyboard, with focus moved into and back out of the form', async () => {
    await ensureRefundablePayment();
    const s = await staffLogin('e2e-mgr'); const { page } = s;
    await openModule(page, 'Billing');
    await page.getByLabel('Client identifier').fill(C);
    await page.getByLabel('Client identifier').press('Enter'); // the form submits from the keyboard
    const trigger = page.locator('button[data-refund-trigger]').first();
    await trigger.waitFor();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const focusedLabel = () => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.labels?.[0]?.textContent?.trim() ?? document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim());
    expect(await focusedLabel()).toBe('Refund amount');
    await page.keyboard.press('Tab'); // reason field
    await page.keyboard.press('Tab'); // submit is disabled until valid, so focus moves to Cancel
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Cancel');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-refund-trigger'));
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toMatch(/^Record a refund for payment /);
    await s.context.close();
  });

  it('keeps the billing workspace within a 375 px viewport (no horizontal page scroll)', async () => {
    await ensureRefundablePayment();
    const s = await staffLogin('e2e-mgr'); const { page } = s;
    await page.setViewportSize({ width: 375, height: 812 });
    // At phone width the workspace navigation is a modal drawer: focus moves in, Escape closes it and
    // returns focus to the button that opened it.
    const opener = page.getByRole('button', { name: 'Open navigation' });
    await opener.click();
    const drawer = page.getByRole('dialog', { name: 'Workspace navigation' });
    await drawer.waitFor();
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="Workspace navigation"]'))).toBe(true);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Open navigation');
    await opener.click();
    await drawer.getByRole('button', { name: 'Billing', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByLabel('Client identifier').fill(C);
    await page.getByLabel('Client identifier').press('Enter');
    await page.locator('button[data-refund-trigger]').first().waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await s.context.close();
  });
  // Phone width for the newer staff surfaces: the page itself must not scroll sideways. Wide tables belong in their
  // own horizontally scrollable region.
  const pageOverflow = (page: import('playwright-core').Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const openAtPhoneWidth = async (who: string, module: string) => {
    const s = await staffLogin(who);
    await s.page.setViewportSize({ width: 375, height: 812 });
    await s.page.getByRole('button', { name: 'Open navigation' }).click();
    await s.page.getByRole('dialog', { name: 'Workspace navigation' }).getByRole('button', { name: module, exact: true }).click();
    await loaded(s);
    return s;
  };
  it('keeps the Tax Rules console, with its forms expanded, within a 375 px viewport', async () => {
    const s = await openAtPhoneWidth('e2e-mgr', 'Tax Rules');
    const panel = s.page.locator('section', { has: s.page.getByRole('heading', { name: 'Tax Rules', exact: true }) });
    await panel.waitFor();
    for (const summary of ['Register a source', 'Draft a rule set']) {
      await panel.getByText(summary, { exact: true }).click();
      await panel.getByRole('form', { name: summary }).waitFor();
    }
    expect(await pageOverflow(s.page)).toBeLessThanOrEqual(0);
    await s.context.close();
  });
  it('keeps Case Workflow and Clients & Engagements within a 375 px viewport', async () => {
    for (const module of ['Case Workflow', 'Clients & Engagements']) {
      const s = await openAtPhoneWidth('e2e-mgr', module);
      expect(await pageOverflow(s.page), module).toBeLessThanOrEqual(0);
      await s.context.close();
    }
  });
  it('keeps the Block 90-93 panels within a 375 px viewport', async () => {
    const acct = await staffLogin('e2e-acct');
    await acct.page.setViewportSize({ width: 375, height: 812 });
    await acct.page.locator('[aria-label="Workload counts"]').waitFor();
    expect(await pageOverflow(acct.page), 'accountant practice operations').toBeLessThanOrEqual(0);
    await acct.context.close();
    for (const module of ['Team Capacity', 'SLA & Escalations']) {
      const s = await openAtPhoneWidth('e2e-mgr', module);
      expect(await pageOverflow(s.page), module).toBeLessThanOrEqual(0);
      await s.context.close();
    }
    for (const module of ['Durable Job Queue', 'Global Practice Search', 'Caseload & Tasks']) {
      const s = await openAtPhoneWidth('e2e-admin', module);
      expect(await pageOverflow(s.page), module).toBeLessThanOrEqual(0);
      await s.context.close();
    }
  });

  it('keeps the audit center, including the security view, within a 375 px viewport', async () => {
    const s = await openAtPhoneWidth('e2e-admin', 'Compliance Audit Log');
    const center = s.page.getByRole('region', { name: 'Audit center' });
    await center.getByRole('cell').first().waitFor();
    expect(await pageOverflow(s.page), 'event list').toBeLessThanOrEqual(0);
    const filters = center.getByRole('form', { name: 'Audit filters' });
    await filters.getByLabel(/Security events only/).check();
    await filters.getByRole('button', { name: 'Apply filters' }).click();
    await center.getByRole('region', { name: 'Security event volume' }).waitFor();
    expect(await pageOverflow(s.page), 'security view').toBeLessThanOrEqual(0);
    await s.context.close();
  });
});
