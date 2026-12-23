import { beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { requireStageEvidence } from '../server/taxguard/postgresStageEvidence';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';
import {
  SandboxFilingTransmitter, SandboxSignatureProvider, assertProviderAllowed, recordFilingAcknowledgement, recordSignatureCallback,
  requestReturnSignature, signCallback, transmitReturn, verifyCallback, integrationBacklog, type FilingTransmitter, type SignatureProvider,
} from '../server/integrations/signatureAndFiling';

// Synthetic client and sandbox providers only. Nothing here signs or files anything with a real service.
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
const preparer = { actorUid: 'usr-staff-01', actorRole: 'accountant' };
const reviewer = { actorUid: 'usr-reviewer-01', actorRole: 'reviewer' };
const signer = { signerName: 'Synthetic Taxpayer', signerEmail: 'taxpayer@example.test' };
let db: DbClient; let workflow: LiveWorkflowRepository; let tax: TaxCalculationEngine;
const sig = new SandboxSignatureProvider(), efile = new SandboxFilingTransmitter();
const SECRET = 'c'.repeat(48);

const approve = async () => {
  await workflow.addCertifiedTaxFact({ ...scope, ...preparer, category: 'wages', subcategory: 'Synthetic', description: 'Synthetic W-2', amount: 52_000 });
  await tax.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' });
  await workflow.submitProfessionalReview({ ...scope, decision: 'APPROVED', workpaperNotes: 'Synthetic independent review.', checklist: [], reviewerUid: 'usr-reviewer-01', reviewerRole: 'reviewer' });
  return workflow.approveTaxReturn({ ...scope, attestationText: 'Synthetic taxpayer approval', actorUid: 'usr-client-01', actorRole: 'client' });
};
const pkg = async () => (await db.query('SELECT status, envelope_id, signed_at FROM taxguard_signature_packages WHERE client_id = $1 AND tax_year = 2025', [scope.clientId])).rows[0];
const filing = async () => (await db.query('SELECT efile_status, transmitted_at, ack_code, provider_configured, submission_mode, manifest_json FROM taxguard_filing_packages WHERE client_id = $1 AND tax_year = 2025', [scope.clientId])).rows[0];
const audit = async (action: string) => (await db.query('SELECT actor_uid, details FROM taxguard_audit_log WHERE action = $1 AND client_id = $2', [action, scope.clientId])).rows;

describe('electronic signature and e-file contracts (sandbox)', () => {
  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db); await seedDatabase(db);
    workflow = new LiveWorkflowRepository(db); tax = new TaxCalculationEngine(db);
    await workflow.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
  });

  it('refuses a signature request before the return is approved, from a client, or with an invalid signer', async () => {
    await expect(requestReturnSignature(db, sig, { ...scope, ...preparer, ...signer })).rejects.toMatchObject({ code: 'SIGNATURE_PACKAGE_NOT_FOUND' });
    await approve();
    await expect(requestReturnSignature(db, sig, { ...scope, actorUid: 'usr-client-01', actorRole: 'client', ...signer })).rejects.toMatchObject({ code: 'STAFF_REQUIRED', status: 403 });
    await expect(requestReturnSignature(db, sig, { ...scope, ...preparer, signerName: 'X', signerEmail: 'not-an-address' })).rejects.toMatchObject({ code: 'INVALID_SIGNER' });
    expect(sig.requests).toHaveLength(0);
  });

  it('sends once, then accepts only a correctly signed, fresh callback for that envelope', async () => {
    const sent = await requestReturnSignature(db, sig, { ...scope, ...preparer, ...signer });
    expect(sent).toMatchObject({ status: 'SENT', mode: 'SANDBOX' });
    await expect(requestReturnSignature(db, sig, { ...scope, ...preparer, ...signer })).rejects.toMatchObject({ code: 'SIGNATURE_ALREADY_REQUESTED' });
    expect(sig.requests).toHaveLength(1);
    expect(JSON.stringify(await audit('SIGNATURE_REQUESTED'))).not.toContain('taxpayer@example.test');

    const body = Buffer.from(JSON.stringify({ envelope_id: sent.envelopeId, status: 'SIGNED' }));
    const now = Math.floor(Date.now() / 1000);
    expect(() => verifyCallback(SECRET, body, signCallback('w'.repeat(48), now, body), String(now))).toThrow('CALLBACK_SIGNATURE_INVALID');
    expect(() => verifyCallback(SECRET, body, signCallback(SECRET, now - 600, body), String(now - 600))).toThrow('CALLBACK_STALE');
    expect(() => verifyCallback('short', body, signCallback(SECRET, now, body), String(now))).toThrow('CALLBACK_NOT_CONFIGURED');
    const tampered = Buffer.from(JSON.stringify({ envelope_id: sent.envelopeId, status: 'DECLINED' }));
    expect(() => verifyCallback(SECRET, tampered, signCallback(SECRET, now, body), String(now))).toThrow('CALLBACK_SIGNATURE_INVALID');
    const event = verifyCallback(SECRET, body, signCallback(SECRET, now, body), String(now));
    await expect(recordSignatureCallback(db, { envelope_id: 'sandbox-env-unknown', status: 'SIGNED' })).rejects.toMatchObject({ code: 'ENVELOPE_UNKNOWN' });
    expect(await recordSignatureCallback(db, event)).toMatchObject({ status: 'SIGNED', duplicate: false });
    expect(await recordSignatureCallback(db, event)).toMatchObject({ status: 'SIGNED', duplicate: true });
    await expect(recordSignatureCallback(db, { envelope_id: sent.envelopeId, status: 'DECLINED' })).rejects.toMatchObject({ code: 'SIGNATURE_STATE_CONFLICT' });
    expect((await pkg()).status).toBe('SIGNED');
    expect(await audit('SIGNATURE_COMPLETED')).toHaveLength(1);
  });

  it('only a reviewer who did not prepare the return transmits, once, and the sandbox never satisfies the filing gate', async () => {
    await expect(transmitReturn(db, efile, { ...scope, ...preparer })).rejects.toMatchObject({ code: 'REVIEWER_REQUIRED', status: 403 });
    await expect(transmitReturn(db, efile, { ...scope, actorUid: 'usr-staff-01', actorRole: 'reviewer' })).rejects.toMatchObject({ code: 'MAKER_CHECKER_SELF_TRANSMISSION_FORBIDDEN' });
    const sent = await transmitReturn(db, efile, { ...scope, ...reviewer });
    expect(sent).toMatchObject({ status: 'SUBMITTED', mode: 'SANDBOX' });
    await expect(transmitReturn(db, efile, { ...scope, ...reviewer })).rejects.toMatchObject({ code: 'ALREADY_TRANSMITTED' });
    expect(efile.transmissions).toHaveLength(1);
    const f = await filing();
    expect(f).toMatchObject({ efile_status: 'SUBMITTED', submission_mode: 'SANDBOX', provider_configured: false });

    expect(await recordFilingAcknowledgement(db, { submission_id: sent.submissionId, result: 'ACCEPTED', ack_code: 'A0000' })).toMatchObject({ status: 'ACCEPTED', duplicate: false });
    expect(await recordFilingAcknowledgement(db, { submission_id: sent.submissionId, result: 'ACCEPTED', ack_code: 'A0000' })).toMatchObject({ duplicate: true });
    await expect(recordFilingAcknowledgement(db, { submission_id: sent.submissionId, result: 'REJECTED', ack_code: 'R0001' })).rejects.toMatchObject({ code: 'ACKNOWLEDGEMENT_CONFLICT' });
    await expect(recordFilingAcknowledgement(db, { submission_id: 'sandbox-sub-unknown', result: 'ACCEPTED', ack_code: 'A0000' })).rejects.toMatchObject({ code: 'SUBMISSION_UNKNOWN' });
    // A sandbox acknowledgement is recorded, but Stage 13 still requires a commissioned provider.
    await expect(db.withTransaction(tx => requireStageEvidence(tx, 13, scope.tenantId, scope.clientId, scope.taxYear))).rejects.toMatchObject({ code: expect.stringMatching(/REQUIRED/) });
    expect((await audit('RETURN_TRANSMITTED'))[0].actor_uid).toBe('usr-reviewer-01');
  });

  it('a lost provider answer is never re-sent, and sandbox providers are refused in production', async () => {
    const db2 = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db2); await seedDatabase(db2);
    const w2 = new LiveWorkflowRepository(db2), t2 = new TaxCalculationEngine(db2);
    await w2.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
    await w2.addCertifiedTaxFact({ ...scope, ...preparer, category: 'wages', subcategory: 'Synthetic', description: 'Synthetic W-2', amount: 40_000 });
    await t2.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' });
    await w2.submitProfessionalReview({ ...scope, decision: 'APPROVED', workpaperNotes: 'Synthetic independent review.', checklist: [], reviewerUid: 'usr-reviewer-01', reviewerRole: 'reviewer' });
    await w2.approveTaxReturn({ ...scope, attestationText: 'Synthetic taxpayer approval', actorUid: 'usr-client-01', actorRole: 'client' });

    let calls = 0;
    const down: SignatureProvider = { name: 'down', mode: 'SANDBOX', requestSignature: async () => { calls++; throw new Error('timeout'); } };
    await expect(requestReturnSignature(db2, down, { ...scope, ...preparer, ...signer })).rejects.toMatchObject({ code: 'SIGNATURE_REQUEST_UNCONFIRMED', status: 503 });
    await expect(requestReturnSignature(db2, down, { ...scope, ...preparer, ...signer })).rejects.toMatchObject({ code: 'SIGNATURE_REQUEST_UNCONFIRMED', status: 409 });
    expect(calls).toBe(1);
    expect((await db2.query("SELECT status FROM taxguard_signature_packages WHERE client_id = $1", [scope.clientId])).rows[0].status).toBe('REQUESTING');
    await expect(w2.approveTaxReturn({ ...scope, attestationText: 'Synthetic approval', actorUid: 'usr-client-01', actorRole: 'client' })).rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    await expect(t2.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' })).rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    expect((await db2.query("SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = 'SIGNATURE_REQUEST_UNCONFIRMED'")).rows[0].n).toBe(1);
    // Simulate reconciliation in this synthetic fixture only. No production reset API is exposed.
    await db2.query("UPDATE taxguard_signature_packages SET status = 'PROVIDER_BLOCKED' WHERE client_id = $1", [scope.clientId]);
    const s2 = await requestReturnSignature(db2, new SandboxSignatureProvider(), { ...scope, ...preparer, ...signer });
    await recordSignatureCallback(db2, { envelope_id: s2.envelopeId, status: 'SIGNED' });

    const lost: FilingTransmitter = { name: 'lost', mode: 'SANDBOX', transmit: async () => { throw new Error('connection reset'); } };
    await expect(transmitReturn(db2, lost, { ...scope, ...reviewer })).rejects.toMatchObject({ code: 'FILING_TRANSMISSION_UNCONFIRMED', status: 503 });
    const again = new SandboxFilingTransmitter();
    await expect(transmitReturn(db2, again, { ...scope, ...reviewer })).rejects.toMatchObject({ code: 'FILING_TRANSMISSION_UNCONFIRMED', status: 409 });
    expect(again.transmissions).toHaveLength(0);
    await expect(w2.approveTaxReturn({ ...scope, attestationText: 'Synthetic approval', actorUid: 'usr-client-01', actorRole: 'client' })).rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    await expect(t2.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' })).rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    expect((await db2.query("SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = 'RETURN_TRANSMISSION_UNCONFIRMED'")).rows[0].n).toBe(1);
    // The lost answer reaches operations as a count; a request reserved longer than the threshold counts as stuck.
    expect(await integrationBacklog(db2)).toEqual({ unconfirmedTransmissions: 1, stuckSignatureRequests: 0 });
    await db2.query("UPDATE taxguard_signature_packages SET status = 'REQUESTING', signature_requested_at = NOW() - interval '20 minutes' WHERE client_id = $1", [scope.clientId]);
    expect(await integrationBacklog(db2)).toEqual({ unconfirmedTransmissions: 1, stuckSignatureRequests: 1 });
    expect(await integrationBacklog(db2, 30)).toEqual({ unconfirmedTransmissions: 1, stuckSignatureRequests: 0 });

    expect(() => assertProviderAllowed(efile, { NODE_ENV: 'production' })).toThrow('INTEGRATION_SANDBOX_IN_PRODUCTION');
    expect(() => assertProviderAllowed({ mode: 'COMMISSIONED' }, { NODE_ENV: 'production' })).not.toThrow();
    await db2.close();
  });

  it('a transmitted return cannot be re-approved or recalculated even at an earlier stage', async () => {
    const before = await filing();
    await db.query('UPDATE taxguard_workflow_cases SET active_stage = 10 WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
    await expect(workflow.approveTaxReturn({ ...scope, attestationText: 'Synthetic approval', actorUid: 'usr-client-01', actorRole: 'client' }))
      .rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    await expect(tax.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' }))
      .rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    await expect(tax.calculateFromCertifiedRecords({ ...scope, ...preparer, formType: '1120-S' }))
      .rejects.toMatchObject({ code: 'EXTERNAL_RETURN_RESERVATION_LOCKED' });
    expect(await filing()).toEqual(before);
  });
});
