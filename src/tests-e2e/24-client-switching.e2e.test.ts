import type { Route } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { C, closeBrowser, dumpOnFailure, loaded, newSession, openModule, ORIGIN, realErrors, sees, staffLogin, UNASSIGNED_CLIENT, type Session } from './helpers';

// A staff member opens one record, starts something, and opens another record before the answer has come. What is then on
// the screen, and what is saved next, must belong to the record that is open. The answers are held back in the browser.
let mgr: Session;
beforeAll(async () => { mgr = await staffLogin('e2e-mgr'); });
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); await mgr.page.unrouteAll({ behavior: 'wait' }); });
afterAll(closeBrowser);

const json = (body: unknown) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
/** Holds the first matching request until `release` is called, and gives a promise for its answer. Later ones are answered at once. */
async function hold(pattern: string, answer: (route: Route) => Promise<void>) {
  let release!: () => void, asked!: () => void, first = true;
  const gate = new Promise<void>(r => { release = r; }), waiting = new Promise<void>(r => { asked = r; });
  await mgr.page.route(pattern, async route => { if (first) { first = false; asked(); await gate; } await answer(route); });
  return { release, waiting };
}

it('document review: a value saved for one document never brings its values back under the next one', async () => {
  const { page } = mgr;
  const doc = (n: string) => ({ documentId: `sw-${n}`, version: 1, clientId: `sw-client-${n}`, clientName: `Synthetic ${n}`, engagementId: 'e', taxYear: 2025, caseId: null, category: 'income', fileName: `synthetic-${n}.pdf`,
    mimeType: 'application/pdf', sizeBytes: 10, status: 'PENDING_REVIEW', quarantineStatus: 'CLEAN', uploadedBy: 'x', uploaderRole: 'client', reviewedBy: null, reviewNote: null, createdAt: '2026-01-01T00:00:00Z', rowVersion: 1, canReview: true });
  const detail = (n: string) => json({ versions: [], history: [], extractions: [{ fieldId: `field-${n}`, version: 1, fieldKey: `value.of.${n}`, proposedValue: `amount ${n}`, confidence: 0.9, provider: 'synthetic', decision: null, verifiedValue: null }] });
  await page.route('**/api/vault/review-queue', json({ items: [doc('one'), doc('two')] }));
  for (const n of ['one', 'two']) await page.route(`**/api/vault/clients/sw-client-${n}/documents/sw-${n}`, detail(n));
  const save = await hold('**/api/vault/clients/sw-client-one/extractions/field-one/verify', json({ ok: true }));
  await openModule(page, 'Document Review');
  await page.getByRole('row', { name: /synthetic-one\.pdf/ }).getByRole('button', { name: 'Review' }).click();
  await sees(page, 'value.of.one');
  await page.getByRole('button', { name: 'Accept', exact: true }).click(); await save.waiting;
  await page.getByRole('row', { name: /synthetic-two\.pdf/ }).getByRole('button', { name: 'Review' }).click();
  await sees(page, 'value.of.two');
  const late = page.waitForResponse(r => r.url().endsWith('/verify')); save.release(); await late; await loaded(mgr);
  expect(await page.getByText('value.of.one').count()).toBe(0);
  expect(await page.getByText('value.of.two').count()).toBe(1);
  expect(await page.getByRole('heading', { name: /^synthetic-two\.pdf/ }).count()).toBe(1);
  expect(await page.getByText('Value accepted.').count()).toBe(0);
  expect(realErrors(mgr)).toEqual([]);
});

it('appointments: the details of one appointment never appear under another one', async () => {
  const { page } = mgr;
  const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const ap = (n: string) => ({ appointmentId: `sw-${n}`, clientId: `sw-client-${n}`, clientName: `Synthetic ${n}`, engagementId: null, category: 'GENERAL', mode: 'PHONE', status: 'REQUESTED', title: `Synthetic meeting ${n}`,
    agenda: `Agenda of ${n}`, startsAt: at(24), endsAt: at(25), timezone: 'UTC', location: null, meetingUrl: null, cancelReason: null, hasStaff: false, version: 1, createdAt: at(0), updatedAt: at(0), staffUid: null, internalNote: `Note of ${n}`, history: [] });
  const list = (n: string) => { const { agenda: _agenda, internalNote: _note, history: _history, ...rest } = ap(n); return { ...rest, agenda: null }; };
  await page.route('**/api/scheduling/schedule**', json([list('one'), list('two')]));
  const first = await hold('**/api/scheduling/clients/sw-client-one/appointments/sw-one', json(ap('one')));
  await page.route('**/api/scheduling/clients/sw-client-two/appointments/sw-two', json(ap('two')));
  await openModule(page, 'Appointments'); await sees(page, 'Synthetic meeting one');
  await page.getByRole('button', { name: /Synthetic meeting one/ }).click(); await first.waiting;
  await page.getByRole('button', { name: /Synthetic meeting two/ }).click();
  await sees(page, 'Agenda: Agenda of two');
  const late = page.waitForResponse(r => r.url().endsWith('/sw-one')); first.release(); await late; await loaded(mgr);
  expect(await page.getByLabel('Appointment details: Synthetic meeting one').count()).toBe(0);
  expect(await page.getByText('Agenda of one').count()).toBe(0);
  expect(await page.getByText('Agenda: Agenda of two').count()).toBe(1);
  expect(realErrors(mgr)).toEqual([]);
});

const threadRow = (n: string) => ({ threadId: `sw-${n}`, clientId: C, engagementId: null, subject: `Synthetic subject ${n}`, category: 'GENERAL', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z', lastMessageAt: '2026-01-01T00:00:00Z', messageCount: 1, unread: 0, awaitingStaffReply: false });
const openClient = (id: string) => mgr.page.getByRole('table', { name: 'Authorized clients' }).getByRole('row').filter({ has: mgr.page.getByText(id, { exact: true }) }).getByRole('button').click();

it('messages: a reply is written under the messages of the conversation it goes to', async () => {
  const { page } = mgr;
  const messages = (n: string) => json({ thread: threadRow(n), messages: [{ messageId: `m-${n}`, threadId: `sw-${n}`, senderRole: 'client', senderKind: 'client', own: false, body: `Synthetic words of ${n}`, visibility: 'CLIENT_VISIBLE', createdAt: '2026-01-01T00:00:00Z' }] });
  await page.route(`**/api/communications/clients/${C}/threads`, json([threadRow('one'), threadRow('two')]));
  const first = await hold(`**/api/communications/clients/${C}/threads/sw-one`, messages('one'));
  await page.route(`**/api/communications/clients/${C}/threads/sw-two`, messages('two'));
  await openModule(page, 'Clients & Engagements'); await openClient(C);
  await page.getByRole('button', { name: /Synthetic subject one/ }).click(); await first.waiting;
  await page.getByRole('button', { name: /Synthetic subject two/ }).click();
  await sees(page, 'Synthetic words of two');
  const late = page.waitForResponse(r => r.url().endsWith('/threads/sw-one')); first.release(); await late; await loaded(mgr);
  expect(await page.getByText('Synthetic words of one').count()).toBe(0);
  expect(await page.getByText('Synthetic words of two').count()).toBe(1);
  expect(realErrors(mgr)).toEqual([]);
});

it('clients: a note written for one client is not carried over to the next one', async () => {
  const { page } = mgr;
  await openModule(page, 'Document Requests'); await openModule(page, 'Clients & Engagements'); await openClient(C);
  const note = page.getByLabel('Internal note (staff only, cannot be edited)'), task = page.getByLabel('Task', { exact: true });
  await note.fill('Synthetic note about the first client'); await task.fill('Synthetic task of the first client');
  await openClient(UNASSIGNED_CLIENT);
  await page.getByRole('heading', { level: 3, name: /individual|business|\(/ }).first().waitFor(); await loaded(mgr);
  expect(await note.inputValue()).toBe('');
  expect(await task.inputValue()).toBe('');
});

it('clients: a slow answer to an earlier search never replaces the newest one', async () => {
  const { page } = mgr;
  const row = (n: string) => ({ clientId: `sw-${n}`, name: `Synthetic result ${n}`, clientType: 'individual', status: 'active', engagements: 0, team: [], openTasks: 0, nextDeadline: null });
  const first = await hold('**/api/practice/clients?q=one**', json({ items: [row('one')], nextCursor: null }));
  await page.route('**/api/practice/clients?q=two**', json({ items: [row('two')], nextCursor: null }));
  await openModule(page, 'Document Requests'); await openModule(page, 'Clients & Engagements');
  await page.getByLabel('Search clients').fill('one'); await first.waiting;
  await page.getByLabel('Search clients').fill('two'); await sees(page, 'Synthetic result two');
  const late = page.waitForResponse(r => /\/clients\?q=one/.test(r.url())); first.release(); await late; await loaded(mgr);
  expect(await page.getByText('Synthetic result one').count()).toBe(0);
  expect(await page.getByText('Synthetic result two').count()).toBe(1);
});

it('lists: a save that ends after another filter was chosen shows the list of that filter', async () => {
  const { page } = mgr;
  const request = (n: string, status: string) => ({ requestId: `sw-${n}`, reference: `REF-${n}`, fullName: `Synthetic person ${n}`, email: 'synthetic@example.test', phone: null, preferredContact: 'EMAIL', topic: 'GENERAL', modePreference: 'PHONE',
    preferredWindows: [], timezone: 'UTC', message: null, status, decisionReason: null, convertedClientId: null, convertedAppointmentId: null, version: 1, createdAt: '2026-01-01T00:00:00Z' });
  const asked: string[] = [];
  await page.route('**/api/consultations/requests?**', route => {
    const status = new URL(route.request().url()).searchParams.get('status')!; asked.push(status);
    return json(status === 'NEW' ? [request('new', status)] : [request('declined', status)])(route);
  });
  const save = await hold('**/api/consultations/requests/sw-new/decision', json({ ...request('new', 'IN_REVIEW'), version: 2 }));
  await openModule(page, 'Consultation Requests');
  const panel = page.getByRole('region', { name: 'Consultation requests', exact: true });
  await panel.getByRole('button', { name: /Synthetic person new/ }).click();
  await panel.getByRole('button', { name: 'Start review' }).click(); await save.waiting;
  await panel.getByLabel('Status').selectOption('DECLINED');
  await sees(page, 'Synthetic person declined');
  const before = asked.length, reloaded = page.waitForResponse(r => r.url().includes('/api/consultations/requests?')); save.release(); await reloaded; await loaded(mgr);
  expect(asked.slice(before)).toEqual(['DECLINED']);
  expect(await panel.getByRole('button', { name: /Synthetic person new/ }).count()).toBe(0);
  expect(await panel.getByRole('button', { name: /Synthetic person declined/ }).count()).toBe(1);
  expect(realErrors(mgr)).toEqual([]);
});

it('audit log: further entries of the previous filter are never added to the newest list, and missing categories are said', async () => {
  const admin = await staffLogin('e2e-admin'), { page } = admin;
  const event = (n: string) => ({ eventId: `sw-${n}`, at: '2026-01-01T00:00:00Z', action: `SYNTHETIC_${n}`, category: 'CASE', actorUid: 'x', actorRole: null, caseId: null, clientId: null, fields: {}, redactedFields: 0 });
  let release!: () => void, asked!: () => void; const gate = new Promise<void>(r => { release = r; }), waiting = new Promise<void>(r => { asked = r; });
  await page.route('**/api/audit-center/categories?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"code":"SYNTHETIC_OUTAGE"}' }));
  await page.route('**/api/audit-center/events?**', async route => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get('cursor')) { asked(); await gate; return json({ items: [event('LATE')], nextCursor: null })(route); }
    return json(q.get('action') ? { items: [event('CHOSEN')], nextCursor: null } : { items: [event('FIRST')], nextCursor: 'more' })(route);
  });
  await openModule(page, 'Compliance Audit Log');
  const center = page.getByRole('region', { name: 'Audit center' });
  await center.getByRole('cell', { name: 'SYNTHETIC_FIRST' }).waitFor();
  await center.getByText('The categories could not be loaded.').waitFor();
  await center.getByRole('button', { name: 'Load more' }).click(); await waiting;
  const filters = center.getByRole('form', { name: 'Audit filters' });
  await filters.getByLabel('Exact action code').fill('SYNTHETIC_CHOSEN'); await filters.getByRole('button', { name: 'Apply filters' }).click();
  await center.getByRole('cell', { name: 'SYNTHETIC_CHOSEN' }).waitFor();
  const late = page.waitForResponse(r => r.url().includes('cursor=more')); release(); await late; await loaded(admin);
  expect(await center.getByRole('cell', { name: /^SYNTHETIC_/ }).allInnerTexts()).toEqual(['SYNTHETIC_CHOSEN']);
  await admin.context.close();
});

it('audit log: when the server never answers, the screen says so after half a minute and can ask again', async () => {
  const admin = await staffLogin('e2e-admin'), { page } = admin; let answers = false;
  await page.route('**/api/audit-center/events?**', async route => { if (answers) await route.continue(); });
  await openModule(page, 'Compliance Audit Log');
  const center = page.getByRole('region', { name: 'Audit center' }), retry = center.getByRole('button', { name: 'Retry' });
  await retry.waitFor({ timeout: 45_000 });
  answers = true; await retry.click(); await center.getByRole('cell').first().waitFor();
  expect(await retry.count()).toBe(0);
  await admin.context.close();
}, 90_000);

it('public demonstration forms say that nothing was sent, without any number', async () => {
  const { page } = await newSession(); await page.goto(ORIGIN + '/#/public-v2');
  const form = page.locator('form').filter({ has: page.locator('#home-email') });
  await form.locator('input[type=text]').first().fill('Synthetic Person'); await form.locator('#home-email').fill('synthetic@example.test'); await form.locator('#home-phone').fill('+12025550100');
  await form.getByRole('checkbox').check(); await form.locator('button[type=submit]').click();
  await page.getByText('Demonstration: nothing was sent').waitFor();
  expect(await page.locator('body').innerText()).not.toMatch(/-DEMO-\d|Confirmation Code|Tracking Number/);
  await page.context().close();
});
