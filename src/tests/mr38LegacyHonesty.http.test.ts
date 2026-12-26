import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

/** MR38 (D49, D51, D52): development routes and screens state no invented fact and return no internal error text. */
vi.mock('../server/auth', async original => ({ ...(await original<object>()),
  authenticateToken: (req: any, _res: unknown, next: () => void) => { req.user = { id: 'syn-client', role: 'client', name: 'Synthetic Client', email: 'syn@example.test' }; next(); } }));
const { calendarRouter } = await import('../server/routes/calendar.routes');
const { accountingIntakeRouter } = await import('../server/routes/accounting-intake.routes');
const { db } = await import('../server/db');
let server: Server, base = '';
beforeAll(async () => {
  const app = express().use(express.json()).use('/calendar', calendarRouter).use('/intake', accountingIntakeRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); });
const post = async (path: string, body: object) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
};

it('a booking has no invented meeting link, event or synchronization', async () => {
  const r = await post('/calendar/book', { date: '2031-03-04', timeSlot: '10:00', meetingType: 'virtual' });
  expect(r.status, r.text).toBe(200);
  const { message, appointment } = JSON.parse(r.text);
  expect(message).toBe('Consultation confirmed.');
  expect(appointment).toMatchObject({ status: 'confirmed', syncStatus: 'not_configured' });
  for (const key of ['virtualMeetingUrl', 'meetingLink', 'googleCalendarEventId', 'lastSyncAttempt', 'clientPhone']) expect(appointment[key], key).toBeUndefined();
});
it('an unexpected failure returns no internal detail', async () => {
  const spy = vi.spyOn(db.appointments, 'set').mockImplementation(() => { throw new Error('internal-detail-38'); });
  const r = await post('/calendar/book', { date: '2031-03-05', timeSlot: '11:00' });
  spy.mockRestore();
  expect(r.status).toBe(500);
  expect(r.text).not.toContain('internal-detail-38');
});
it('no route returns a raw error message with a server error', () => {
  const routes = fs.readdirSync('src/server/routes').filter(f => f.endsWith('.ts'));
  expect(routes.filter(f => /status\(500\)[^\n]*\b(err|error|e)\??\.message/.test(fs.readFileSync(`src/server/routes/${f}`, 'utf8')))).toEqual([]);
});
it('the identity screen mentions no simulated clearance and no invented reviewer', () => {
  expect(fs.readFileSync('src/components/portal/StageOneIdentityWizard.tsx', 'utf8')).not.toMatch(/simulate staff|Enable Reviewer Role|Elena Rostova/);
});
