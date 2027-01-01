import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { auditAccessibility } from '../a11yAudit';
import { ORIGIN, api, closeBrowser, control, dumpOnFailure, durableSession, liveSessionWithToken, providerControl, providerToken, realErrors, sees, type Session } from '../helpers';

// From an uploaded file to an agent's result, in the browser, on this run's real server and PostgreSQL. The files are uploaded
// as the pages do it: with engagement and year, without a case. Nobody types the number of a document.
const PREPARER = 'd0000000-0000-4000-8000-000000000002', REVIEWER = 'd0000000-0000-4000-8000-0000000000a5', MANAGER = 'd0000000-0000-4000-8000-0000000000d1', OUTSIDER = 'd0000000-0000-4000-8000-0000000000a6', ADMIN = 'd0000000-0000-4000-8000-00000000000c';
const CLIENT = 'E2EAID1', CASE = 'e2e-aid-case', SCOPE = { tenant_id: 'tenantE2E', client_id: CLIENT, tax_case_id: CASE, tax_year: 2025 };
const tokens: Record<string, string> = {};
const list = (uid: string, scope: Record<string, unknown> = SCOPE) => api(tokens[uid], 'POST', '/api/ai-workforce/case-documents', { scope });
const upload = async (fileName: string, text: string, check = true) => {
  const query = new URLSearchParams({ engagementId: 'e2e-aid-engagement', taxYear: '2025', category: 'income', fileName });
  const sent = await fetch(`${ORIGIN}/api/vault/clients/${CLIENT}/documents?${query}`, { method: 'POST', body: `%PDF-1.4\n${text}\n%%EOF`,
    headers: { Authorization: `Bearer ${tokens[PREPARER]}`, 'Content-Type': 'application/pdf', 'Idempotency-Key': 'agent-documents-' + fileName } });
  const answer = await sent.json(); expect(sent.status, JSON.stringify(answer)).toBe(201);
  if (!check) return;
  const c = control(), path = `/api/vault/clients/${CLIENT}/documents/${answer.documentId}`;
  expect((await fetch(c.origin + '/e2e/scan', { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify({ tenant: 'tenantE2E', client: CLIENT, documentId: answer.documentId, version: 1, result: 'CLEAN' }) })).status).toBe(200);
  const { rowVersion } = (await api(tokens[MANAGER], 'GET', path)).body.versions[0];
  const approved = await api(tokens[MANAGER], 'POST', path + '/versions/1/review', { decision: 'approve', rowVersion }); expect(approved.status, JSON.stringify(approved.body)).toBe(200);
};
const openCase = async (uid: string) => {
  const s = await liveSessionWithToken(tokens[uid], '/staff');
  await s.page.getByRole('button', { name: CASE.slice(0, 16) }).first().click();
  await s.page.getByRole('group', { name: 'Documents of this case' }).first().waitFor();
  return s;
};
const boxes = (s: Session, panel: number) => s.page.getByRole('group', { name: 'Documents of this case' }).nth(panel);

beforeAll(async () => {
  for (const uid of [PREPARER, REVIEWER, MANAGER, OUTSIDER, ADMIN]) {
    expect((await providerControl('/e2e/provider-user', { uid, email: `${uid}@example.test`, name: `Synthetic ${uid}`, password: 'Synthetic-pass-1!' })).status).toBe(200);
    const session = await durableSession(await providerToken(uid)); expect(session.status, uid).toBe(200); tokens[uid] = session.body.token;
  }
  await upload('statement-a.pdf', 'Synthetic statement'); await upload('statement-b.pdf', 'Synthetic statement'); await upload('not-checked.pdf', 'Synthetic unchecked', false);
});
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });

it('gives the list to the case team only, and only checked documents', async () => {
  const mine = await list(PREPARER); expect(mine.status, JSON.stringify(mine.body)).toBe(200);
  expect(mine.body.items.map((d: { file_name: string }) => d.file_name)).toEqual(['statement-a.pdf', 'statement-b.pdf']);
  expect(JSON.stringify(mine.body)).not.toMatch(/[0-9a-f]{64}|https?:|storage/i);
  expect((await list('')).status).toBe(401); expect((await list(OUTSIDER)).status).toBe(403);
  expect((await list(PREPARER, { ...SCOPE, tenant_id: 'tenantE2EOther' })).status).toBe(403);
  expect((await list(PREPARER, { ...SCOPE, client_id: 'e2eClient' })).status).toBeGreaterThanOrEqual(400);
});

it('finds two copies among ticked documents, and the reviewer sees the result', async () => {
  const s = await openCase(PREPARER), group = boxes(s, 0);
  await group.getByRole('checkbox').first().waitFor(); expect(await group.getByRole('checkbox').count()).toBe(2); expect(await group.innerText()).not.toContain('not-checked.pdf');
  // By keyboard: the boxes are ordinary checkboxes.
  await group.getByRole('checkbox', { name: /statement-a\.pdf/ }).focus(); await s.page.keyboard.press('Space');
  await group.getByRole('checkbox', { name: /statement-b\.pdf/ }).check(); await sees(s.page, '2 of up to 10 selected.');
  await s.page.getByRole('button', { name: 'Run A10 Byte-Duplicate Check' }).click();
  const found = async (uid: string) => (await api(tokens[uid], 'GET', `/api/ai-workforce/cases/${CASE}/advisories?${new URLSearchParams({ client_id: CLIENT, tax_year: '2025', agent_id: 'A10' })}`)).body;
  await expect.poll(async () => JSON.stringify(await found(PREPARER)), { timeout: 30_000 }).toContain('advisory_id');
  await sees(s.page, '1 exact byte-duplicate group(s) covering 2 of 2'); expect(realErrors(s)).toEqual([]); await s.context.close();
  expect(JSON.stringify(await found(REVIEWER))).toContain('advisory_id');
});

it('fills in the document of an evidence link, and runs another agent with a ticked document', async () => {
  const s = await openCase(PREPARER);
  await s.page.getByText('A11 · Link a fact to a workpaper').click();
  await s.page.getByLabel('Document of this case (fills in ID and version)').selectOption({ label: 'statement-a.pdf (version 1, income)' });
  expect(await s.page.getByLabel('Evidence source ID', { exact: true }).inputValue()).toMatch(/^[0-9a-f-]{36}$/); expect(await s.page.getByLabel('Document version', { exact: true }).inputValue()).toBe('1');
  await s.page.getByLabel('Select application agent').selectOption('A05'); await boxes(s, 1).getByRole('checkbox', { name: /statement-a\.pdf/ }).check();
  await s.page.getByRole('button', { name: 'Run A05 Advisory' }).click();
  await expect.poll(async () => JSON.stringify((await api(tokens[PREPARER], 'GET', `/api/ai-workforce/cases/${CASE}/advisories?${new URLSearchParams({ client_id: CLIENT, tax_year: '2025', agent_id: 'A05' })}`)).body), { timeout: 30_000 }).toContain('advisory_id');
  expect(realErrors(s)).toEqual([]); await s.context.close();
});

it('shows the document requests that an A09 result was made from, and takes a decision from the reviewer only while they are unchanged', async () => {
  const ask = async (title: string, required: boolean) => { const sent = await fetch(`${ORIGIN}/api/vault/clients/${CLIENT}/requests`, { method: 'POST', headers: { Authorization: `Bearer ${tokens[MANAGER]}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'agent-a09-' + title.replaceAll(' ', '-') },
    body: JSON.stringify({ engagementId: 'e2e-aid-engagement', taxYear: 2025, title, category: 'income', required }) }); expect(sent.status, await sent.text()).toBeLessThan(300); };
  const a09Advisories = async () => {
    const response = await api(tokens[PREPARER], 'GET', `/api/ai-workforce/cases/${CASE}/advisories?${new URLSearchParams({ client_id: CLIENT, tax_year: '2025', agent_id: 'A09' })}`);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body.items as { advisory_id: string }[];
  };
  await ask('Synthetic wages', true); await ask('Synthetic letter', false);
  // A prior advisory already has the same heading. A heading-only wait can close the page before the
  // second execution finishes, racing the subsequent request mutation with the snapshot creation.
  const run = async () => {
    const before = new Set((await a09Advisories()).map(a => a.advisory_id));
    const session = await openCase(PREPARER);
    await session.page.getByLabel('Select application agent').selectOption('A09');
    await session.page.getByRole('button', { name: 'Run A09 Advisory' }).click();
    let advisoryId = '';
    await expect.poll(async () => {
      const fresh = (await a09Advisories()).filter(a => !before.has(a.advisory_id));
      advisoryId = fresh.length === 1 ? fresh[0].advisory_id : '';
      return advisoryId;
    }, { timeout: 30_000 }).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    await session.page.locator(`article[data-advisory-id="${advisoryId}"]`).getByText('Document requests of revision', { exact: false }).waitFor();
    return { session, advisoryId };
  };
  const first = await run(), s = first.session;
  const table = s.page.locator(`article[data-advisory-id="${first.advisoryId}"]`).getByRole('table', { name: 'Document requests at the time of this result' });
  await table.waitFor();
  expect(await table.getByRole('row').count()).toBe(3); expect(await table.innerText()).toMatch(/Required\s+Not received/); expect(await table.innerText()).toMatch(/Optional\s+Not received/);
  expect(await auditAccessibility(s.page, 'details[open]')).toEqual([]); expect(realErrors(s)).toEqual([]); await s.context.close();
  const judge = async (advisoryId: string) => {
    const r = await openCase(REVIEWER), card = r.page.locator(`article[data-advisory-id="${advisoryId}"]`);
    await card.waitFor();
    await card.getByLabel('Review reason for A09').fill('Synthetic review of the list');
    await card.getByRole('button', { name: 'ACKNOWLEDGE' }).click();
    return r;
  };
  const r = await judge(first.advisoryId); await sees(r.page, 'Recorded human decision (ACKNOWLEDGE) for A09.'); await r.context.close();
  // Confirm the exact second advisory exists BEFORE changing its backing document requests.
  // This must fail closed: the reviewer cannot acknowledge a stale collection snapshot.
  const second = await run(); await second.session.context.close();
  await ask('Synthetic later statement', true);
  const late = await judge(second.advisoryId); await late.page.getByRole('alert').first().waitFor();
  expect(await late.page.getByText('Recorded human decision (ACKNOWLEDGE) for A09.').count()).toBe(0);
  await late.context.close();
});

it('says so when the list cannot be loaded, and loads it on request', async () => {
  const s = await liveSessionWithToken(tokens[PREPARER], '/staff'); let broken = true;
  await s.page.route('**/api/ai-workforce/case-documents', route => broken ? route.abort('connectionreset') : route.continue());
  await s.page.getByRole('button', { name: CASE.slice(0, 16) }).first().click();
  const again = boxes(s, 0).getByRole('button', { name: 'Load again' }); await again.waitFor(); expect(await boxes(s, 0).getByRole('checkbox').count()).toBe(0);
  broken = false; await again.click(); await boxes(s, 0).getByRole('checkbox').first().waitFor(); await s.context.close();
});

it.each([[1280, 800], [390, 844]])('is accessible at %i pixels', async (width, height) => {
  const s = await openCase(PREPARER); await s.page.setViewportSize({ width, height }); await boxes(s, 1).getByRole('checkbox').first().waitFor();
  const audit = await auditAccessibility(s.page, 'fieldset'); expect(audit, JSON.stringify(audit).slice(0, 1500)).toEqual([]);
  expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true); await s.context.close();
});

// Last, because a stop is not lifted again. A10 ran above on the same documents, so only the stop can refuse it here.
it('refuses the agent once an administrator has stopped it, and records no result', async () => {
  // The list of the whole case stays readable; asking for A10 alone is refused once it is stopped.
  const results = async () => { const r = await api(tokens[PREPARER], 'GET', `/api/ai-workforce/cases/${CASE}/advisories?${new URLSearchParams({ client_id: CLIENT, tax_year: '2025' })}`); expect(r.status, JSON.stringify(r.body)).toBe(200); return (r.body.items as { agent_id: string; advisory_id: string }[]).filter(a => a.agent_id === 'A10').map(a => a.advisory_id).sort(); };
  const before = await results(); expect(before.length).toBeGreaterThan(0);
  const stop = await api(tokens[ADMIN], 'POST', '/api/ai-governance/kill-switches', { scope: 'AGENT', agent_id: 'A10', reason: 'Synthetic stop of the duplicate check' }); expect(stop.status, JSON.stringify(stop.body)).toBe(201);
  const s = await openCase(PREPARER);
  for (const name of [/statement-a\.pdf/, /statement-b\.pdf/]) await boxes(s, 0).getByRole('checkbox', { name }).check();
  await s.page.getByRole('button', { name: 'Run A10 Byte-Duplicate Check' }).click();
  await sees(s.page, 'An administrator has stopped this agent. Nothing was run or recorded.'); await s.context.close();
  expect(await results()).toEqual(before);
});
