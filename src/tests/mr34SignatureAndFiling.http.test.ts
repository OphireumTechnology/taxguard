import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { generateSessionToken, newId } from '../server/security/authSecurity';
import { signCallback } from '../server/integrations/signatureAndFiling';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';

// Sandbox mode and synthetic data only; these routes reach no real signature or e-file service.
const SIG_SECRET = 's'.repeat(48), ACK_SECRET = 'a'.repeat(48);
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
let db: DbClient; let server: Server; let base = '';
const tokens: Record<string, string> = {};
const saved = { ...process.env };

async function session(id: string) {
  const { rawToken, tokenHash } = generateSessionToken();
  await db.query(`SELECT * FROM taxguard_create_session($1, $2, $3, 30, 480, 'x', 'vitest')`, [newId('sess'), tokenHash, id]);
  tokens[id] = rawToken;
}
async function call(who: string | null, path: string, body: unknown, headers: Record<string, string> = {}, raw?: string) {
  const r = await fetch(base + '/api' + path, { method: 'POST',
    headers: { ...(who ? { Authorization: 'Bearer ' + tokens[who] } : {}), 'Content-Type': 'application/json', ...headers },
    body: raw ?? JSON.stringify(body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}
function signed(secret: string, payload: unknown) {
  const raw = JSON.stringify(payload), ts = Math.floor(Date.now() / 1000);
  return { raw, headers: { 'x-taxguard-signature': signCallback(secret, ts, raw), 'x-taxguard-timestamp': String(ts) } };
}

describe('signature and filing routes (sandbox)', () => {
  beforeAll(async () => {
    process.env.TAXGUARD_INTEGRATIONS_MODE = 'sandbox';
    process.env.TAXGUARD_SIGNATURE_CALLBACK_SECRET = SIG_SECRET;
    process.env.TAXGUARD_FILING_CALLBACK_SECRET = ACK_SECRET;
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db); await seedDatabase(db);
    const workflow = new LiveWorkflowRepository(db), tax = new TaxCalculationEngine(db);
    await workflow.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
    await workflow.addCertifiedTaxFact({ ...scope, actorUid: 'usr-staff-01', actorRole: 'accountant', category: 'wages', subcategory: 'Synthetic', description: 'Synthetic W-2', amount: 61_000 });
    await tax.calculateFromCertifiedRecords({ ...scope, actorUid: 'usr-staff-01', actorRole: 'accountant', filingStatus: 'SINGLE' });
    await workflow.submitProfessionalReview({ ...scope, decision: 'APPROVED', workpaperNotes: 'Synthetic independent review.', checklist: [], reviewerUid: 'usr-reviewer-01', reviewerRole: 'reviewer' });
    await workflow.approveTaxReturn({ ...scope, attestationText: 'Synthetic taxpayer approval', actorUid: 'usr-client-01', actorRole: 'client' });
    for (const id of ['usr-staff-01', 'usr-reviewer-01', 'usr-client-01']) await session(id);
    server = createTaxGuardApp(db).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    for (const k of ['TAXGUARD_INTEGRATIONS_MODE', 'TAXGUARD_SIGNATURE_CALLBACK_SECRET', 'TAXGUARD_FILING_CALLBACK_SECRET']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  it('runs signature, transmission and acknowledgement end to end, with each step guarded', async () => {
    const path = `/filing/clients/${scope.clientId}`;
    expect((await call(null, `${path}/signature/request`, { taxYear: 2025 })).status).toBe(401);
    expect((await call('usr-client-01', `${path}/signature/request`, { taxYear: 2025, signerName: 'Synthetic Taxpayer', signerEmail: 'taxpayer@example.test' })).status).toBe(403);
    expect((await call('usr-staff-01', `${path}/signature/request`, { taxYear: 1900, signerName: 'Synthetic Taxpayer', signerEmail: 'taxpayer@example.test' })).json.code).toBe('INVALID_TAX_YEAR');
    const sent = await call('usr-staff-01', `${path}/signature/request`, { taxYear: 2025, signerName: 'Synthetic Taxpayer', signerEmail: 'taxpayer@example.test' });
    expect(sent.status).toBe(201);
    expect(sent.json).toMatchObject({ status: 'SENT', mode: 'SANDBOX' });

    expect((await call('usr-reviewer-01', `${path}/transmit`, { taxYear: 2025 })).json.code).toBe('TAXPAYER_SIGNATURE_REQUIRED');

    const unsigned = await call(null, '/integrations/signature/callback', null, {}, JSON.stringify({ envelope_id: sent.json.envelopeId, status: 'SIGNED' }));
    expect(unsigned).toMatchObject({ status: 401, json: { code: 'CALLBACK_SIGNATURE_INVALID' } });
    const wrongKey = signed(ACK_SECRET, { envelope_id: sent.json.envelopeId, status: 'SIGNED' });
    expect((await call(null, '/integrations/signature/callback', null, wrongKey.headers, wrongKey.raw)).status).toBe(401);
    const ok = signed(SIG_SECRET, { envelope_id: sent.json.envelopeId, status: 'SIGNED' });
    expect((await call(null, '/integrations/signature/callback', null, ok.headers, ok.raw)).json).toMatchObject({ status: 'SIGNED', duplicate: false });

    expect((await call('usr-staff-01', `${path}/transmit`, { taxYear: 2025 })).json.code).toBe('REVIEWER_REQUIRED');
    const filed = await call('usr-reviewer-01', `${path}/transmit`, { taxYear: 2025 });
    expect(filed).toMatchObject({ status: 201, json: { status: 'SUBMITTED', mode: 'SANDBOX' } });

    const ack = signed(ACK_SECRET, { submission_id: filed.json.submissionId, result: 'ACCEPTED', ack_code: 'A0000' });
    expect((await call(null, '/integrations/filing/acknowledgement', null, ack.headers, ack.raw)).json).toMatchObject({ status: 'ACCEPTED' });
    const malformed = signed(ACK_SECRET, { submission_id: filed.json.submissionId, result: 'MAYBE', ack_code: 'A0000' });
    expect((await call(null, '/integrations/filing/acknowledgement', null, malformed.headers, malformed.raw)).json.code).toBe('CALLBACK_MALFORMED');

    const { rows } = await db.query('SELECT provider_configured, submission_mode FROM taxguard_filing_packages WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
    expect(rows[0]).toEqual({ provider_configured: false, submission_mode: 'SANDBOX' });
  });
});
