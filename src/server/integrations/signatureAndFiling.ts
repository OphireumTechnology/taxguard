import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { DbClient, DbTransaction } from '../db/postgres';
import { appendAuditLog } from '../audit/auditService';
import { isReviewerRole, sha256Hex } from '../security/authSecurity';

/**
 * Electronic signature (Form 8879) and e-file transmission contracts (MR34 Phase 8).
 *
 * No real provider is commissioned. The sandbox providers below exist only to exercise these contracts locally:
 * they are refused in production, every record they touch is marked SANDBOX, and nothing they produce is evidence
 * that a return was signed or filed with the IRS.
 *
 * Order of operations, each step audited:
 *   approved return (Stage 10) -> signature requested -> verified signature callback -> transmission by a reviewer
 *   other than the preparer -> verified acknowledgement callback.
 * Provider calls happen outside database transactions; a request is first reserved under a row lock, so two callers
 * cannot both send.
 */

export type IntegrationMode = 'SANDBOX' | 'COMMISSIONED';

export interface SignatureProvider {
  readonly name: string;
  readonly mode: IntegrationMode;
  requestSignature(input: { requestId: string; formCode: string; returnSeal: string; signerName: string; signerEmail: string }): Promise<{ envelopeId: string }>;
}

export interface FilingTransmitter {
  readonly name: string;
  readonly mode: IntegrationMode;
  transmit(input: { requestId: string; formType: string; taxYear: number; returnSeal: string; manifestSeal: string }): Promise<{ submissionId: string }>;
}

export class IntegrationError extends Error {
  constructor(public readonly code: string, public readonly status = 409) { super(code); }
}

/** A sandbox provider in production is a configuration error, not a degraded mode. */
export function assertProviderAllowed(provider: { mode: IntegrationMode }, env: NodeJS.ProcessEnv = process.env) {
  if (provider.mode === 'SANDBOX' && (env.NODE_ENV === 'production' || env.TAXGUARD_RUNTIME === 'production')) {
    throw new IntegrationError('INTEGRATION_SANDBOX_IN_PRODUCTION', 503);
  }
}

export class SandboxSignatureProvider implements SignatureProvider {
  readonly name = 'sandbox-signature';
  readonly mode = 'SANDBOX' as const;
  readonly requests: Array<{ requestId: string; formCode: string }> = [];
  async requestSignature(input: { requestId: string; formCode: string }) {
    this.requests.push({ requestId: input.requestId, formCode: input.formCode });
    return { envelopeId: `sandbox-env-${randomUUID()}` };
  }
}

export class SandboxFilingTransmitter implements FilingTransmitter {
  readonly name = 'sandbox-efile';
  readonly mode = 'SANDBOX' as const;
  readonly transmissions: Array<{ requestId: string; taxYear: number }> = [];
  async transmit(input: { requestId: string; taxYear: number }) {
    this.transmissions.push({ requestId: input.requestId, taxYear: input.taxYear });
    return { submissionId: `sandbox-sub-${randomUUID()}` };
  }
}

const CALLBACK_TOLERANCE_SECONDS = 300;

/** HMAC-SHA-256 over `${timestamp}.${rawBody}`; also used by tests and the sandbox to sign callbacks. */
export function signCallback(secret: string, timestamp: number, rawBody: string | Buffer) {
  return createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
}

export function verifyCallback(secret: string, rawBody: Buffer | undefined, signature: unknown, timestamp: unknown, nowSeconds = Math.floor(Date.now() / 1000)): Record<string, unknown> {
  if (!secret || secret.length < 32) throw new IntegrationError('CALLBACK_NOT_CONFIGURED', 503);
  if (!rawBody || typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature) || typeof timestamp !== 'string' || !/^\d{9,11}$/.test(timestamp)) {
    throw new IntegrationError('CALLBACK_SIGNATURE_INVALID', 401);
  }
  const ts = Number(timestamp);
  if (Math.abs(nowSeconds - ts) > CALLBACK_TOLERANCE_SECONDS) throw new IntegrationError('CALLBACK_STALE', 401);
  const expected = Buffer.from(signCallback(secret, ts, rawBody), 'hex');
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new IntegrationError('CALLBACK_SIGNATURE_INVALID', 401);
  let parsed: unknown;
  try { parsed = JSON.parse(rawBody.toString('utf8')); } catch { throw new IntegrationError('CALLBACK_MALFORMED', 400); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new IntegrationError('CALLBACK_MALFORMED', 400);
  return parsed as Record<string, unknown>;
}

type Actor = { tenantId: string; clientId: string; taxYear: number; actorUid: string; actorRole: string };

async function currentApproval(db: DbClient | Parameters<Parameters<DbClient['withTransaction']>[0]>[0], a: Actor) {
  const r = await db.query<{ approval_id: string; hash_seal: string; preparer_uid: string }>(
    `SELECT approval_id, hash_seal, preparer_uid FROM taxguard_approvals
     WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND approval_type = 'STAGE_10_FINAL_RETURN' AND status = 'APPROVED'
     ORDER BY created_at DESC, approval_id DESC LIMIT 1`, [a.tenantId, a.clientId, a.taxYear]);
  return r.rows[0];
}

/** Serialize reservation with approval, recalculation and return-to-prior-stage operations. */
async function lockCase(tx: DbTransaction, a: Actor) {
  const result = await tx.query(
    'SELECT case_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE',
    [a.tenantId, a.clientId, a.taxYear]);
  if (!result.rows.length) throw new IntegrationError('CASE_NOT_FOUND', 404);
}

/** Staff sends the approved return's Form 8879 for the taxpayer's signature. */
export async function requestReturnSignature(db: DbClient, provider: SignatureProvider, a: Actor & { signerName: string; signerEmail: string }) {
  assertProviderAllowed(provider);
  if (a.actorRole === 'client') throw new IntegrationError('STAFF_REQUIRED', 403);
  const name = String(a.signerName || '').trim(), email = String(a.signerEmail || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new IntegrationError('INVALID_SIGNER', 400);
  const requestId = randomUUID();
  const reserved = await db.withTransaction(async (tx) => {
    await lockCase(tx, a);
    const pkg = (await tx.query<{ package_id: string; status: string; form_code: string }>(
      `SELECT package_id, status, form_code FROM taxguard_signature_packages WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
      [a.tenantId, a.clientId, a.taxYear])).rows[0];
    if (!pkg) throw new IntegrationError('SIGNATURE_PACKAGE_NOT_FOUND', 404);
    if (pkg.status === 'REQUESTING') throw new IntegrationError('SIGNATURE_REQUEST_UNCONFIRMED', 409);
    if (pkg.status !== 'PROVIDER_BLOCKED' && pkg.status !== 'DECLINED') throw new IntegrationError('SIGNATURE_ALREADY_REQUESTED', 409);
    const approval = await currentApproval(tx, a);
    if (!approval) throw new IntegrationError('APPROVED_RETURN_REQUIRED', 409);
    await tx.query(
      `UPDATE taxguard_signature_packages SET status = 'REQUESTING', signature_request_id = $2, provider_name = $3, provider_status = $4,
         approval_id = $5, signer_name = $6, signer_email = $7, envelope_id = NULL, signed_at = NULL, signature_requested_at = NOW(), row_version = row_version + 1
       WHERE package_id = $1`, [pkg.package_id, requestId, provider.name, provider.mode, approval.approval_id, name, email]);
    return { packageId: pkg.package_id, formCode: pkg.form_code, seal: approval.hash_seal };
  });
  let envelopeId: string;
  try {
    ({ envelopeId } = await provider.requestSignature({ requestId, formCode: reserved.formCode, returnSeal: reserved.seal, signerName: name, signerEmail: email }));
    if (typeof envelopeId !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(envelopeId)) throw new Error('bad envelope');
  } catch {
    // A timeout or malformed response does not prove that the provider failed to create an envelope.
    // Keep the reservation; an authorized operator must reconcile it with the provider before another request.
    await appendAuditLog(db, { tenantId: a.tenantId, category: 'SIGNATURE', action: 'SIGNATURE_REQUEST_UNCONFIRMED',
      actorUid: a.actorUid, actorRole: a.actorRole, clientId: a.clientId, targetId: reserved.packageId,
      details: { provider: provider.name, requestId } });
    throw new IntegrationError('SIGNATURE_REQUEST_UNCONFIRMED', 503);
  }
  await db.withTransaction(async (tx) => {
    const u = await tx.query(`UPDATE taxguard_signature_packages SET status = 'SENT', envelope_id = $3, row_version = row_version + 1
       WHERE package_id = $1 AND signature_request_id = $2 AND status = 'REQUESTING'`, [reserved.packageId, requestId, envelopeId]);
    if (u.rowCount !== 1) throw new IntegrationError('SIGNATURE_REQUEST_SUPERSEDED', 409);
    // The signer's address is kept on the package, not copied into the audit trail.
    await appendAuditLog(tx, { tenantId: a.tenantId, category: 'SIGNATURE', action: 'SIGNATURE_REQUESTED', actorUid: a.actorUid, actorRole: a.actorRole,
      clientId: a.clientId, targetId: reserved.packageId, details: { provider: provider.name, mode: provider.mode, envelopeId } });
  });
  return { packageId: reserved.packageId, status: 'SENT', envelopeId, mode: provider.mode };
}

/** Provider callback: SIGNED or DECLINED for an envelope this system sent. Replays are answered without change. */
export async function recordSignatureCallback(db: DbClient, event: Record<string, unknown>) {
  const envelopeId = event.envelope_id, outcome = event.status;
  if (typeof envelopeId !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(envelopeId) || (outcome !== 'SIGNED' && outcome !== 'DECLINED')) {
    throw new IntegrationError('CALLBACK_MALFORMED', 400);
  }
  return db.withTransaction(async (tx) => {
    const pkg = (await tx.query<{ package_id: string; tenant_id: string; client_id: string; tax_year: number; status: string; approval_id: string | null }>(
      `SELECT package_id, tenant_id, client_id, tax_year, status, approval_id FROM taxguard_signature_packages WHERE envelope_id = $1 FOR UPDATE`, [envelopeId])).rows[0];
    if (!pkg) throw new IntegrationError('ENVELOPE_UNKNOWN', 404);
    if (pkg.status === outcome) return { packageId: pkg.package_id, status: pkg.status, duplicate: true };
    if (pkg.status !== 'SENT') throw new IntegrationError('SIGNATURE_STATE_CONFLICT', 409);
    // A signature binds to the approval it was requested for; a newer approval needs a new signature.
    const approval = await currentApproval(tx, { tenantId: pkg.tenant_id, clientId: pkg.client_id, taxYear: pkg.tax_year, actorUid: '', actorRole: '' });
    if (!approval || approval.approval_id !== pkg.approval_id) throw new IntegrationError('SIGNATURE_APPROVAL_SUPERSEDED', 409);
    await tx.query(`UPDATE taxguard_signature_packages SET status = $2, signed_at = CASE WHEN $2 = 'SIGNED' THEN NOW() ELSE NULL END, row_version = row_version + 1 WHERE package_id = $1`,
      [pkg.package_id, outcome]);
    await appendAuditLog(tx, { tenantId: pkg.tenant_id, category: 'SIGNATURE', action: outcome === 'SIGNED' ? 'SIGNATURE_COMPLETED' : 'SIGNATURE_DECLINED',
      actorUid: 'signature-provider', actorRole: 'system', clientId: pkg.client_id, targetId: pkg.package_id, details: { envelopeId } });
    return { packageId: pkg.package_id, status: outcome, duplicate: false };
  });
}

/** A reviewer other than the preparer transmits a signed, approved return. */
export async function transmitReturn(db: DbClient, transmitter: FilingTransmitter, a: Actor) {
  assertProviderAllowed(transmitter);
  if (!isReviewerRole(a.actorRole)) throw new IntegrationError('REVIEWER_REQUIRED', 403);
  const requestId = randomUUID();
  const reserved = await db.withTransaction(async (tx) => {
    await lockCase(tx, a);
    const filing = (await tx.query<{ package_id: string; form_type: string; transmitted_at: string | null; efile_status: string; manifest_json: Record<string, unknown> }>(
      `SELECT package_id, form_type, transmitted_at, efile_status, manifest_json FROM taxguard_filing_packages WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
      [a.tenantId, a.clientId, a.taxYear])).rows[0];
    if (!filing) throw new IntegrationError('FILING_PACKAGE_NOT_FOUND', 404);
    if (filing.transmitted_at || filing.efile_status !== 'PROVIDER_BLOCKED') throw new IntegrationError('ALREADY_TRANSMITTED', 409);
    // A request whose outcome was never confirmed is resolved with the provider by staff, never re-sent from here.
    if (filing.manifest_json?.transmissionRequestId) throw new IntegrationError('FILING_TRANSMISSION_UNCONFIRMED', 409);
    const approval = await currentApproval(tx, a);
    if (!approval) throw new IntegrationError('APPROVED_RETURN_REQUIRED', 409);
    if (approval.preparer_uid === a.actorUid) throw new IntegrationError('MAKER_CHECKER_SELF_TRANSMISSION_FORBIDDEN', 403);
    const sig = (await tx.query<{ status: string; approval_id: string | null }>(
      `SELECT status, approval_id FROM taxguard_signature_packages WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [a.tenantId, a.clientId, a.taxYear])).rows[0];
    if (!sig || sig.status !== 'SIGNED' || sig.approval_id !== approval.approval_id) throw new IntegrationError('TAXPAYER_SIGNATURE_REQUIRED', 409);
    const manifestSeal = sha256Hex(JSON.stringify(filing.manifest_json ?? {}));
    await tx.query(`UPDATE taxguard_filing_packages SET manifest_json = manifest_json || $2::jsonb, row_version = row_version + 1 WHERE package_id = $1`,
      [filing.package_id, JSON.stringify({ transmissionRequestId: requestId, provider: transmitter.name, mode: transmitter.mode })]);
    return { packageId: filing.package_id, formType: filing.form_type, seal: approval.hash_seal, manifestSeal };
  });
  let submissionId: string;
  try {
    ({ submissionId } = await transmitter.transmit({ requestId, formType: reserved.formType, taxYear: a.taxYear, returnSeal: reserved.seal, manifestSeal: reserved.manifestSeal }));
    if (typeof submissionId !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(submissionId)) throw new Error('bad submission');
  } catch {
    // The outcome is unknown, so the reservation stays for staff to confirm with the provider; it is never re-sent automatically.
    await appendAuditLog(db, { tenantId: a.tenantId, category: 'FILING', action: 'RETURN_TRANSMISSION_UNCONFIRMED', actorUid: a.actorUid, actorRole: a.actorRole,
      clientId: a.clientId, targetId: reserved.packageId, details: { provider: transmitter.name, requestId } });
    throw new IntegrationError('FILING_TRANSMISSION_UNCONFIRMED', 503);
  }
  await db.withTransaction(async (tx) => {
    const u = await tx.query(
      `UPDATE taxguard_filing_packages SET efile_status = 'SUBMITTED', transmitted_at = NOW(), submission_mode = $3, provider_configured = $4,
         manifest_json = manifest_json || $5::jsonb, row_version = row_version + 1
       WHERE package_id = $1 AND efile_status = 'PROVIDER_BLOCKED' AND transmitted_at IS NULL AND manifest_json->>'transmissionRequestId' = $2`,
      [reserved.packageId, requestId, transmitter.mode, transmitter.mode === 'COMMISSIONED', JSON.stringify({ submissionId })]);
    if (u.rowCount !== 1) throw new IntegrationError('FILING_STATE_CONFLICT', 409);
    await appendAuditLog(tx, { tenantId: a.tenantId, category: 'FILING', action: 'RETURN_TRANSMITTED', actorUid: a.actorUid, actorRole: a.actorRole,
      clientId: a.clientId, targetId: reserved.packageId, details: { provider: transmitter.name, mode: transmitter.mode, submissionId } });
  });
  return { packageId: reserved.packageId, status: 'SUBMITTED', submissionId, mode: transmitter.mode };
}

/** Provider acknowledgement: ACCEPTED or REJECTED once per submission; a different second answer is refused. */
export async function recordFilingAcknowledgement(db: DbClient, event: Record<string, unknown>) {
  const submissionId = event.submission_id, result = event.result, ackCode = event.ack_code;
  if (typeof submissionId !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(submissionId) || (result !== 'ACCEPTED' && result !== 'REJECTED') ||
      typeof ackCode !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(ackCode)) {
    throw new IntegrationError('CALLBACK_MALFORMED', 400);
  }
  return db.withTransaction(async (tx) => {
    const f = (await tx.query<{ package_id: string; tenant_id: string; client_id: string; efile_status: string; ack_code: string | null }>(
      `SELECT package_id, tenant_id, client_id, efile_status, ack_code FROM taxguard_filing_packages WHERE manifest_json->>'submissionId' = $1 AND transmitted_at IS NOT NULL FOR UPDATE`,
      [submissionId])).rows[0];
    if (!f) throw new IntegrationError('SUBMISSION_UNKNOWN', 404);
    if (f.efile_status === result && f.ack_code === ackCode) return { packageId: f.package_id, status: result, duplicate: true };
    if (f.efile_status !== 'SUBMITTED') throw new IntegrationError('ACKNOWLEDGEMENT_CONFLICT', 409);
    await tx.query(`UPDATE taxguard_filing_packages SET efile_status = $2, ack_code = $3, ack_received_at = NOW(), row_version = row_version + 1 WHERE package_id = $1`,
      [f.package_id, result, ackCode]);
    await appendAuditLog(tx, { tenantId: f.tenant_id, category: 'FILING', action: result === 'ACCEPTED' ? 'RETURN_ACCEPTED' : 'RETURN_REJECTED',
      actorUid: 'filing-provider', actorRole: 'system', clientId: f.client_id, targetId: f.package_id, details: { submissionId, ackCode } });
    return { packageId: f.package_id, status: result, duplicate: false };
  });
}

/**
 * Work that needs a person: transmissions whose provider answer was lost (never re-sent automatically) and signature
 * requests still reserved after the provider call should have finished. Counts only, for operational alerts.
 */
export async function integrationBacklog(db: Pick<DbClient, 'query'>, stuckAfterMinutes = 15) {
  const r = await db.query<{ unconfirmed: number; stuck: number }>(
    `SELECT (SELECT count(*)::int FROM taxguard_filing_packages
               WHERE transmitted_at IS NULL AND manifest_json ? 'transmissionRequestId') AS unconfirmed,
            (SELECT count(*)::int FROM taxguard_signature_packages
               WHERE status = 'REQUESTING' AND signature_requested_at < NOW() - make_interval(mins => $1::int)) AS stuck`, [stuckAfterMinutes]);
  return { unconfirmedTransmissions: r.rows[0]?.unconfirmed ?? 0, stuckSignatureRequests: r.rows[0]?.stuck ?? 0 };
}
