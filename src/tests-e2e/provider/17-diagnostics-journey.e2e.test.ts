import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { auditAccessibility } from '../a11yAudit';
import { api, closeBrowser, dumpOnFailure, durableSession, liveSessionWithToken, providerControl, providerToken, realErrors, sees, type Session } from '../helpers';

// The diagnostics command center on the real server, with this run's PostgreSQL. The findings are real: the constraints
// that the migrations add as NOT VALID. One of them is taken through every step by two administrators. Nothing is repaired:
// the repair and test references are synthetic text.
const FIRST = 'd0000000-0000-4000-8000-00000000000a', SECOND = 'd0000000-0000-4000-8000-00000000000b', ACCOUNTANT = 'd0000000-0000-4000-8000-000000000002', REVIEWER = 'd0000000-0000-4000-8000-0000000000fa';
const tokens: Record<string, string> = {};
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });
beforeAll(async () => {
  for (const uid of [FIRST, SECOND, ACCOUNTANT, REVIEWER]) {
    expect((await providerControl('/e2e/provider-user', { uid, email: `${uid}@example.test`, name: `Synthetic ${uid}`, password: 'Synthetic-pass-1!' })).status).toBe(200);
    const session = await durableSession(await providerToken(uid)); expect(session.status, uid).toBe(200); tokens[uid] = session.body.token;
  }
});
const open = async (uid: string) => {
  const s = await liveSessionWithToken(tokens[uid], '/staff');
  await s.page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await s.page.getByRole('heading', { level: 1, name: 'Diagnostics' }).waitFor();
  await s.page.getByRole('heading', { level: 2, name: 'Findings' }).waitFor();
  return s;
};
let subject = '';
const openFinding = async (s: Session) => { await s.page.getByRole('button', { name: `Open finding DAG02-04 ${subject}`, exact: true }).click(); await s.page.getByRole('heading', { level: 2, name: `Finding DAG02-04: ${subject}` }).waitFor(); };
const step = async (s: Session, button: string, state: string, reference?: string) => {
  // The page starts with an empty note for every new state, so wait for the state that offers this step.
  await s.page.getByRole('button', { name: button, exact: true }).waitFor();
  await s.page.getByLabel(/^Note for the next step/).fill(`Synthetic note: ${button}`);
  if (reference) await s.page.getByLabel(/^Reference/).fill(reference);
  await s.page.getByRole('button', { name: button, exact: true }).click();
  await sees(s.page, `Saved. The finding is now: ${state}.`);
};

describe('who may use the diagnostics', () => {
  it('refuses a missing session, an accountant and a reviewer, for reading and for running', async () => {
    for (const [method, path] of [['GET', '/api/diagnostics'], ['POST', '/api/diagnostics/runs'], ['GET', '/api/diagnostics/findings']]) {
      expect((await api('', method, path, method === 'POST' ? {} : undefined)).status, `${method} ${path}`).toBe(401);
      for (const uid of [ACCOUNTANT, REVIEWER]) expect((await api(tokens[uid], method, path, method === 'POST' ? {} : undefined)).status, `${method} ${path} ${uid}`).toBe(403);
    }
  });
});

describe('from detection to report', () => {
  it('says that nothing was measured before the first diagnosis, then records real findings', async () => {
    const s = await open(FIRST);
    await sees(s.page, 'No findings are recorded for this selection.');
    await s.page.getByRole('button', { name: 'Run diagnosis', exact: true }).click();
    await sees(s.page, /Diagnosis recorded\. New findings: \d+\. Opened again: 0\./);
    await s.page.getByRole('combobox', { name: /^Module/ }).selectOption('DAG02');
    const button = s.page.getByRole('button', { name: /^Open finding DAG02-04 / }).first(); await button.waitFor();
    subject = (await button.getAttribute('aria-label'))!.replace('Open finding DAG02-04 ', '');
    // What no source has measured is named as not measured, and there is no invented score.
    const shown = await s.page.locator('main, body').first().innerText(); expect(shown).toMatch(/not measured/i); expect(shown).not.toMatch(/health score|\d+ ?% healthy/i);
    expect(realErrors(s)).toEqual([]); await s.context.close();
  });

  it('needs a second administrator for the approval and for the verification', async () => {
    const a = await open(FIRST); await openFinding(a);
    await step(a, 'Start investigation', 'Investigating'); await step(a, 'Confirm, with the cause', 'Validated'); await step(a, 'Recommend a correction', 'Recommended');
    await sees(a.page, 'Approve the correction: another administrator has to do this.');
    await a.page.getByLabel(/^Note for the next step/).fill('Synthetic note: own approval'); expect(await a.page.getByRole('button', { name: 'Approve the correction', exact: true }).isDisabled()).toBe(true);
    const own = await api(tokens[FIRST], 'GET', '/api/diagnostics/findings?module=DAG02&limit=100'), row = own.body.items.find((f: { subject: string }) => f.subject === subject);
    const forced = await api(tokens[FIRST], 'POST', `/api/diagnostics/findings/${row.findingId}/move`, { to: 'APPROVED', version: row.version, note: 'Synthetic own approval' });
    expect(forced.status, JSON.stringify(forced.body)).toBeGreaterThanOrEqual(400); expect((await api(tokens[FIRST], 'GET', `/api/diagnostics/findings/${row.findingId}`)).body.state).toBe('RECOMMENDED');
    const b = await open(SECOND); await openFinding(b); await step(b, 'Approve the correction', 'Approved');
    // The page of the first administrator is old now: it says so and shows the present state.
    await a.page.getByRole('button', { name: 'Refresh diagnostics', exact: true }).click(); await openFinding(a);
    await step(a, 'Record the repair', 'Repaired', 'synthetic-change-1'); await step(a, 'Record the test', 'Tested', 'synthetic-test-run-1');
    await sees(a.page, 'Verify: another administrator has to do this.');
    for (const s of [a, b]) { expect(realErrors(s)).toEqual([]); await s.context.close(); }
  });

  it('does not accept a repair that the next measurement contradicts', async () => {
    const b = await open(SECOND); await openFinding(b);
    await b.page.getByRole('button', { name: 'Verify', exact: true }).waitFor(); await b.page.getByLabel(/^Note for the next step/).fill('Synthetic note: verify'); await b.page.getByRole('button', { name: 'Verify', exact: true }).click();
    // The constraint is still not validated, because nothing was really repaired.
    await b.page.getByRole('alert').first().waitFor(); await sees(b.page, 'synthetic-change-1');
    const row = (await api(tokens[SECOND], 'GET', '/api/diagnostics/findings?module=DAG02&limit=100')).body.items.find((f: { subject: string }) => f.subject === subject); expect(row.state).toBe('TESTED'); expect(row.present).toBe(true);
    await b.context.close();
  });
});

describe('the page itself', () => {
  it.each([[1280, 800], [390, 844]])('is accessible and does not overflow at %i pixels', async (width, height) => {
    const s = await liveSessionWithToken(tokens[SECOND], '/staff'); await s.page.getByRole('button', { name: 'Diagnostics', exact: true }).click(); await s.page.getByRole('heading', { level: 2, name: 'Findings' }).waitFor();
    await s.page.setViewportSize({ width, height }); await openFinding(s);
    const audit = await auditAccessibility(s.page, 'section[aria-labelledby="diagnostics-heading"]'); expect(audit, JSON.stringify(audit).slice(0, 1500)).toEqual([]);
    expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await s.context.close();
  });
});
