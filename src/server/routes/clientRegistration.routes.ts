/**
 * TaxGuard AI — Client Registration, Idempotent Provisioning Recovery & Identity Verification
 * (Master Recovery 7.1 — Phase 04)
 *
 * - Production posture: `POST /api/auth/register` fails closed with `410 SUPABASE_REGISTRATION_REQUIRED`
 *   matching PR #93 (`recovery/master-5.4-ci-restoration`) so Supabase Auth remains authoritative.
 * - Authorized non-production dev/test posture: executes full 12-step synthetic client registration
 *   with password policy enforcement, duplicate prevention, fail-closed email verification dispatch
 *   handling (`503 EMAIL_VERIFICATION_DISPATCH_UNAVAILABLE` when email transport is unconfigured and
 *   local dev bypass is not explicitly requested), unique `TG-YYYY-XXXXXX` Client ID generation,
 *   transactional tenant + client + onboarding dossier + Stage 01 case initialization, and audit logging.
 * - Idempotent recovery (`POST /api/auth/provision-client`): safely resumes any interrupted onboarding
 *   provisioning without creating duplicate client profiles, orphaned identities, or duplicate Stage 01 cases.
 * - Identity Verification Wizard (`POST /api/onboarding/identity-verification` & `GET`).
 */

import { MAX_PASSWORD_LENGTH } from '../security/authSecurity';
import { getEffectiveMinPasswordLength } from '../security/passwordPolicy';
import crypto from 'crypto';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { SqlExecutor, TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  createDurableSession,
  hashPasswordScrypt,
  isLocalAuthAuthorized,
  requireAuth,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The canonical client ID for a sequence value (taxguard_provision_client_identity in proposal 20261012060000). */
export function formatCanonicalClientId(sequenceValue: number): string {
  if (!Number.isSafeInteger(sequenceValue) || sequenceValue < 1) throw new Error('CLIENT_COUNTER_CORRUPT');
  if (sequenceValue <= 999_999_999) return sequenceValue < 1000 ? String(sequenceValue).padStart(3, '0') : String(sequenceValue);
  let remaining = sequenceValue - 1_000_000_000;
  for (let prefixLength = 1; prefixLength <= 9; prefixLength++) {
    const suffixLength = 9 - prefixLength;
    const suffixCapacity = 10 ** suffixLength;
    const blockCapacity = suffixCapacity * 26 ** prefixLength;
    if (remaining < blockCapacity) {
      let prefixIndex = Math.floor(remaining / suffixCapacity);
      const suffixIndex = remaining % suffixCapacity;
      let prefix = '';
      for (let position = 0; position < prefixLength; position++) {
        prefix = String.fromCharCode(65 + (prefixIndex % 26)) + prefix;
        prefixIndex = Math.floor(prefixIndex / 26);
      }
      return prefix + (suffixLength === 0 ? '' : String(suffixIndex).padStart(suffixLength, '0'));
    }
    remaining -= blockCapacity;
  }
  throw new Error('CLIENT_ID_NAMESPACE_EXHAUSTED');
}

/**
 * Allocates the next canonical client ID inside the caller's transaction. The counter row is locked, so
 * concurrent registrations serialize and never receive the same ID; an existing ID is never reissued.
 */
export async function allocateCanonicalClientId(tx: SqlExecutor): Promise<string> {
  const locked = await tx.query(`SELECT current_sequence FROM taxguard_client_id_sequence WHERE id = 'primary' FOR UPDATE`);
  if (!locked.rows[0]) throw new Error('CLIENT_COUNTER_CORRUPT');
  const next = await tx.query(
    `UPDATE taxguard_client_id_sequence SET current_sequence = current_sequence + 1, updated_at = NOW()
     WHERE id = 'primary' RETURNING current_sequence`
  );
  const clientId = formatCanonicalClientId(Number(next.rows[0]?.current_sequence));
  const taken = await tx.query(`SELECT 1 FROM taxguard_clients WHERE client_id = $1 LIMIT 1`, [clientId]);
  if (taken.rows[0]) throw new Error('CLIENT_ID_COLLISION');
  return clientId;
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (password.length < getEffectiveMinPasswordLength('client_registration')) return `Password must be at least ${getEffectiveMinPasswordLength('client_registration')} characters.`;
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

export interface ProvisioningResult {
  provisionId: string;
  tenantId: string;
  userId: string;
  clientId: string;
  dossierId: string;
  caseId: string;
  activeStage: number;
  state: 'COMPLETED';
  resumed: boolean;
}

/**
 * Idempotently ensures a user has exactly one client profile, onboarding dossier,
 * and initial Stage 01 tax case without creating duplicates or orphaned identities.
 */
async function ensureClientProvisioningTx(
  tx: SqlExecutor,
  params: {
    userId: string;
    tenantId: string;
    email: string;
    legalName: string;
    phone?: string | null;
    entityType?: string;
    taxYear: number;
    consentVersion: string;
    idempotencyKey?: string | null;
    emailVerified: boolean;
    emailDispatchStatus: 'PENDING' | 'VERIFIED_LOCAL_DEV' | 'DISPATCH_UNAVAILABLE' | 'SENT';
  }
): Promise<ProvisioningResult> {
  let resumed = false;

  // 1. Check existing provision or client record for this user
  const provRes = await tx.query(
    `SELECT * FROM taxguard_registration_provisions WHERE user_id = $1 LIMIT 1`,
    [params.userId]
  );
  const existingProv = provRes.rows[0];

  const existingClientRes = await tx.query(
    `SELECT client_id FROM taxguard_clients WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
    [params.tenantId, params.userId]
  );
  let clientId: string =
    existingProv?.client_id ||
    existingClientRes.rows[0]?.client_id ||
    (await allocateCanonicalClientId(tx));

  if (existingProv || existingClientRes.rows[0]) {
    resumed = true;
  }

  const provisionId: string = existingProv?.provision_id || `prov_${crypto.randomUUID()}`;
  if (!existingProv) {
    await tx.query(
      `INSERT INTO taxguard_registration_provisions (
        provision_id, tenant_id, user_id, email, client_id, idempotency_key,
        state, email_verified, email_dispatch_status, consent_version
      ) VALUES ($1,$2,$3,$4,$5,$6,'IDENTITY_CREATED',$7,$8,$9)`,
      [
        provisionId,
        params.tenantId,
        params.userId,
        params.email,
        clientId,
        params.idempotencyKey || null,
        params.emailVerified,
        params.emailDispatchStatus,
        params.consentVersion,
      ]
    );
  }

  // 2. Ensure taxguard_clients record exists (idempotent)
  if (!existingClientRes.rows[0]) {
    await tx.query(
      `INSERT INTO taxguard_clients (
        client_id, tenant_id, user_id, legal_name, email, phone, entity_type, status, profile_data
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'onboarding',$8::jsonb)
      ON CONFLICT (client_id) DO NOTHING`,
      [
        clientId,
        params.tenantId,
        params.userId,
        params.legalName,
        params.email,
        params.phone || null,
        params.entityType || 'INDIVIDUAL',
        JSON.stringify({ consentVersion: params.consentVersion, provisionedBy: 'client_registration' }),
      ]
    );
  }
  await tx.query(
    `UPDATE taxguard_registration_provisions SET state = 'CLIENT_CREATED', updated_at = NOW() WHERE provision_id = $1`,
    [provisionId]
  );

  // 3. Ensure onboarding dossier exists (idempotent via UNIQUE(tenant_id, client_id))
  const existingDossier = await tx.query(
    `SELECT dossier_id FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2 LIMIT 1`,
    [params.tenantId, clientId]
  );
  let dossierId: string;
  if (existingDossier.rows[0]) {
    dossierId = String(existingDossier.rows[0].dossier_id);
  } else {
    dossierId = `dos_${crypto.randomUUID()}`;
    await tx.query(
      `INSERT INTO taxguard_onboarding_dossiers (
        dossier_id, tenant_id, client_id, user_id, current_step, steps_data, irc_7216_consent, engagement_signed, status
      ) VALUES ($1,$2,$3,$4,1,$5::jsonb,TRUE,FALSE,'IN_PROGRESS')`,
      [
        dossierId,
        params.tenantId,
        clientId,
        params.userId,
        JSON.stringify({ consentVersion: params.consentVersion, emailVerified: params.emailVerified }),
      ]
    );
  }
  await tx.query(
    `UPDATE taxguard_registration_provisions SET dossier_id = $1, state = 'DOSSIER_CREATED', updated_at = NOW() WHERE provision_id = $2`,
    [dossierId, provisionId]
  );

  // 4. Ensure initial Stage 01 case exists for this client + tax year (prevents duplicate Stage 01 cases)
  const existingCase = await tx.query(
    `SELECT case_id, active_stage FROM taxguard_cases
     WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
     ORDER BY created_at ASC LIMIT 1`,
    [params.tenantId, clientId, params.taxYear]
  );
  let caseId: string;
  let activeStage = 1;
  if (existingCase.rows[0]) {
    caseId = String(existingCase.rows[0].case_id);
    activeStage = Number(existingCase.rows[0].active_stage || 1);
  } else {
    caseId = `case_${crypto.randomUUID()}`;
    const engagementId = `eng_${params.taxYear}_${clientId}`;
    await tx.query(
      `INSERT INTO taxguard_cases (
        case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, return_family, status
      ) VALUES ($1,$2,$3,$4,$5,1,$6,'ACTIVE')`,
      [
        caseId,
        params.tenantId,
        clientId,
        engagementId,
        params.taxYear,
        params.entityType === 'PARTNERSHIP' ? '1065' : params.entityType === 'S_CORP' ? '1120S' : '1040',
      ]
    );
    await tx.query(
      `INSERT INTO taxguard_case_stage_events (
        event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, reason, actor_uid, actor_role
      ) VALUES ($1,$2,$3,'CREATED',NULL,1,'SYSTEM_VERIFIED',$4::jsonb,'Stage 01 initialized during client onboarding provisioning',$5,'client')`,
      [
        `evt_${crypto.randomUUID()}`,
        params.tenantId,
        caseId,
        JSON.stringify({ clientId, dossierId, consentVersion: params.consentVersion }),
        params.userId,
      ]
    );
  }

  await tx.query(
    `UPDATE taxguard_registration_provisions
     SET case_id = $1, state = 'COMPLETED', updated_at = NOW()
     WHERE provision_id = $2`,
    [caseId, provisionId]
  );

  await recordAuditEvent(tx, {
    tenantId: params.tenantId,
    actorUid: params.userId,
    actorRole: 'client',
    action: resumed ? 'CLIENT_PROVISIONING_RECOVERED' : 'CLIENT_REGISTRATION_PROVISIONED',
    resourceType: 'client_provision',
    resourceId: provisionId,
    outcome: 'SUCCESS',
    details: { clientId, dossierId, caseId, taxYear: params.taxYear, resumed },
  });

  return {
    provisionId,
    tenantId: params.tenantId,
    userId: params.userId,
    clientId,
    dossierId,
    caseId,
    activeStage,
    state: 'COMPLETED',
    resumed,
  };
}

export function createClientRegistrationRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  // Client Registration — Production fails closed to Supabase Auth (matching PR #93 410 contract)
  router.post('/auth/register', async (req: Request, res: Response) => {
    if (process.env.NODE_ENV === 'production' || !isLocalAuthAuthorized()) {
      res.status(410).json({
        code: 'SUPABASE_REGISTRATION_REQUIRED',
        error: 'Client registration in production must complete through Supabase Auth with verified email dispatch.',
      });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const legalName = String(body.legalName || body.name || '').trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const entityType = String(body.entityType || 'INDIVIDUAL').toUpperCase();
    const taxYear = Number(body.taxYear || 2025);
    const consentAccepted = body.consentAccepted === true;
    const consentVersion = String(body.consentVersion || 'v2026.1');
    const idempotencyKey = req.header('Idempotency-Key') || (body.idempotencyKey ? String(body.idempotencyKey).trim() : null);

    if (!EMAIL_RE.test(email) || !legalName) {
      res.status(400).json({
        code: 'INVALID_REGISTRATION_PAYLOAD',
        error: 'A valid email address and legalName are required.',
      });
      return;
    }
    const pwError = validatePasswordStrength(password);
    if (pwError) {
      res.status(400).json({ code: 'WEAK_PASSWORD', error: pwError });
      return;
    }
    if (!consentAccepted) {
      res.status(400).json({
        code: 'CONSENT_REQUIRED',
        error: 'Electronic disclosure and IRC Section 7216 intake consent must be accepted prior to registration.',
      });
      return;
    }

    // Fail-closed email verification dispatch check (reconciled with PR #93 Master Recovery 6.5)
    const emailTransportConfigured = Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST);
    const allowLocalDevVerification = body.localDevSkipEmailDispatch === true;
    if (!emailTransportConfigured && !allowLocalDevVerification) {
      res.status(503).json({
        code: 'EMAIL_VERIFICATION_DISPATCH_UNAVAILABLE',
        error: 'Verification email dispatch provider is not configured. Registration failed closed to prevent unverified accounts.',
      });
      return;
    }

    try {
      // Idempotency replay check by Idempotency-Key
      if (idempotencyKey) {
        const existingByKey = await db.query(
          `SELECT * FROM taxguard_registration_provisions WHERE idempotency_key = $1 LIMIT 1`,
          [idempotencyKey]
        );
        if (existingByKey.rows[0]) {
          const row = existingByKey.rows[0];
          res.status(200).json({
            replayed: true,
            provisionId: row.provision_id,
            tenantId: row.tenant_id,
            userId: row.user_id,
            clientId: row.client_id,
            dossierId: row.dossier_id,
            caseId: row.case_id,
            activeStage: 1,
            state: row.state,
          });
          return;
        }
      }

      // Duplicate registration guard
      const existingUser = await db.query(
        `SELECT id FROM taxguard_users WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );
      if (existingUser.rows[0]) {
        res.status(409).json({
          code: 'DUPLICATE_REGISTRATION',
          error: 'An account with this email address already exists. Sign in or run provisioning recovery.',
        });
        return;
      }

      const tenantId = String(body.tenantId || `tenant_client_${crypto.randomBytes(6).toString('hex')}`);
      const userId = `usr_${crypto.randomUUID()}`;
      const passwordHash = hashPasswordScrypt(password);

      const provisioned = await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_users (id, tenant_id, email, name, role, status, password_hash, mfa_enabled)
           VALUES ($1,$2,$3,$4,'client','active',$5,FALSE)`,
          [userId, tenantId, email, legalName, passwordHash]
        );

        return ensureClientProvisioningTx(tx, {
          userId,
          tenantId,
          email,
          legalName,
          phone,
          entityType,
          taxYear,
          consentVersion,
          idempotencyKey,
          emailVerified: true,
          emailDispatchStatus: emailTransportConfigured ? 'SENT' : 'VERIFIED_LOCAL_DEV',
        });
      });

      const session = await createDurableSession(db, {
        id: userId,
        tenantId,
        role: 'client',
        mfaVerified: false,
        aal: 'aal1',
        authProvider: 'local_dev',
      });

      res.status(201).json({
        ...provisioned,
        emailVerified: true,
        token: session.token,
        expiresAt: session.expiresAt,
        aal: session.aal,
        user: {
          id: userId,
          tenantId,
          email,
          name: legalName,
          role: 'client',
          status: 'active',
          clientId: provisioned.clientId,
        },
      });
    } catch {
      res.status(503).json({
        code: 'REGISTRATION_PROVISIONING_UNAVAILABLE',
        error: 'Unable to complete client registration transaction at this time.',
      });
    }
  });

  // Idempotent Client Provisioning & Interrupted Onboarding Recovery
  router.post(
    '/auth/provision-client',
    requireAuth('PROVISION_AUTH_REQUIRED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const taxYear = Number(body.taxYear || 2025);
      const legalName = String(body.legalName || actor.name).trim();
      const phone = body.phone ? String(body.phone).trim() : null;
      const entityType = String(body.entityType || 'INDIVIDUAL').toUpperCase();
      const consentVersion = String(body.consentVersion || 'v2026.1');

      try {
        const result = await db.withTransaction(async (tx) =>
          ensureClientProvisioningTx(tx, {
            userId: actor.userId,
            tenantId: actor.tenantId,
            email: actor.email,
            legalName,
            phone,
            entityType,
            taxYear,
            consentVersion,
            emailVerified: true,
            emailDispatchStatus: 'VERIFIED_LOCAL_DEV',
          })
        );
        res.status(200).json(result);
      } catch {
        res.status(503).json({
          code: 'PROVISION_RECOVERY_FAILED',
          error: 'Unable to complete idempotent client provisioning recovery.',
        });
      }
    }
  );

  // Identity Verification Wizard — Submit
  router.post(
    '/onboarding/identity-verification',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ID_VERIFY_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const documentType = String(body.documentType || 'DRIVERS_LICENSE').toUpperCase();
      const documentLast4 = String(body.documentLast4 || '').trim();
      const issuingJurisdiction = String(body.issuingJurisdiction || '').trim();
      const ssnItinLast4 = body.ssnItinLast4 ? String(body.ssnItinLast4).trim() : null;
      const selfieAttestation = body.selfieAttestation === true;

      if (!/^[A-Za-z0-9]{4}$/.test(documentLast4) || !issuingJurisdiction) {
        res.status(400).json({
          code: 'INVALID_IDENTITY_VERIFICATION',
          error: 'documentLast4 (4 alphanumeric chars) and issuingJurisdiction are required.',
        });
        return;
      }

      // Resolve client_id owned by actor (clients cannot verify another client's identity)
      let clientId = String(body.clientId || '').trim();
      if (!STAFF_WORKFORCE_ROLES.has(actor.role)) {
        const clientRes = await db.query(
          `SELECT client_id FROM taxguard_clients WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
          [actor.tenantId, actor.userId]
        );
        if (!clientRes.rows[0]) {
          res.status(404).json({ code: 'CLIENT_PROFILE_NOT_FOUND', error: 'Client profile must be provisioned first.' });
          return;
        }
        clientId = String(clientRes.rows[0].client_id);
      } else if (!clientId) {
        res.status(400).json({ code: 'CLIENT_ID_REQUIRED', error: 'clientId is required.' });
        return;
      }

      const evidenceSha256 = crypto
        .createHash('sha256')
        .update(JSON.stringify({ tenantId: actor.tenantId, clientId, documentType, documentLast4, issuingJurisdiction, selfieAttestation }))
        .digest('hex');
      const verificationId = `idv_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_identity_verifications (
            verification_id, tenant_id, client_id, user_id, document_type, document_last4,
            issuing_jurisdiction, ssn_itin_last4, selfie_attestation, evidence_sha256, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SUBMITTED')
          ON CONFLICT (tenant_id, client_id) DO UPDATE SET
            document_type = EXCLUDED.document_type,
            document_last4 = EXCLUDED.document_last4,
            issuing_jurisdiction = EXCLUDED.issuing_jurisdiction,
            ssn_itin_last4 = EXCLUDED.ssn_itin_last4,
            selfie_attestation = EXCLUDED.selfie_attestation,
            evidence_sha256 = EXCLUDED.evidence_sha256,
            status = 'SUBMITTED',
            updated_at = NOW()`,
          [
            verificationId,
            actor.tenantId,
            clientId,
            actor.userId,
            documentType,
            documentLast4,
            issuingJurisdiction,
            ssnItinLast4,
            selfieAttestation,
            evidenceSha256,
          ]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'IDENTITY_VERIFICATION_SUBMITTED',
          resourceType: 'identity_verification',
          resourceId: clientId,
          outcome: 'SUCCESS',
          details: { documentType, issuingJurisdiction, selfieAttestation },
        });
      });

      res.status(201).json({
        verificationId,
        clientId,
        documentType,
        issuingJurisdiction,
        selfieAttestation,
        evidenceSha256,
        status: 'SUBMITTED',
      });
    }
  );

  // Identity Verification Wizard — Read
  router.get(
    '/onboarding/identity-verification',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ID_VERIFY_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const isStaff = STAFF_WORKFORCE_ROLES.has(actor.role);
      const clientId = req.query.clientId ? String(req.query.clientId) : null;
      const rows = !isStaff
        ? await db.query(
            `SELECT verification_id, client_id, document_type, document_last4, issuing_jurisdiction, selfie_attestation, evidence_sha256, status, updated_at
             FROM taxguard_identity_verifications
             WHERE tenant_id = $1 AND user_id = $2
             LIMIT 1`,
            [actor.tenantId, actor.userId]
          )
        : clientId
          ? await db.query(
              `SELECT verification_id, client_id, document_type, document_last4, issuing_jurisdiction, selfie_attestation, evidence_sha256, status, updated_at
               FROM taxguard_identity_verifications
               WHERE tenant_id = $1 AND client_id = $2`,
              [actor.tenantId, clientId]
            )
          : await db.query(
              `SELECT verification_id, client_id, document_type, document_last4, issuing_jurisdiction, selfie_attestation, evidence_sha256, status, updated_at
               FROM taxguard_identity_verifications
               WHERE tenant_id = $1
               ORDER BY updated_at DESC LIMIT 100`,
              [actor.tenantId]
            );
      res.json({ verifications: rows.rows });
    }
  );

  return router;
}
