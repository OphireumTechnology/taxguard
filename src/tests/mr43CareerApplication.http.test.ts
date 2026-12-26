import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { createTaxGuardApp } from '../server/postgresApp';

// D97: the application form sends exactly these fields (src/services/api.ts). Synthetic data.
const FORM = { jobId: 'tax-manager-cpa', jobTitle: 'Senior Tax Manager (CPA)', fullName: 'Synthetic Applicant', email: 'applicant@example.test', phone: '+1-803-555-0199', coverLetter: 'Ten synthetic years' };
let db: DbClient; let server: Server; let url = '';
const send = async (body: unknown) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() as any }; };
const stored = async () => (await db.query('SELECT application_id, full_name, email, phone, cover_note FROM taxguard_career_applications')).rows;
beforeAll(async () => {
  db = await createPgAdapter({ pgliteDir: 'memory://' }); await ensureSchema(db);
  server = createTaxGuardApp(db).listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', () => r()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/careers/apply`;
});
afterAll(async () => { await new Promise<void>(r => server.close(() => r())); await db.close(); });

it('refuses an application without a name or a valid address and stores nothing', async () => {
  for (const body of [{}, { ...FORM, fullName: ' ' }, { ...FORM, fullName: undefined }, { ...FORM, email: 'nobody' }]) expect((await send(body)).status).toBe(400);
  expect(await stored()).toEqual([]);
});
it('keeps the cover note and answers with the number the form shows', async () => {
  const { status, json } = await send(FORM);
  expect(status).toBe(201); expect(json.applicantId).toMatch(/^capp/);
  expect(await stored()).toEqual([{ application_id: json.applicantId, full_name: FORM.fullName, email: FORM.email, phone: FORM.phone, cover_note: FORM.coverLetter }]);
});
