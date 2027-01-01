/**
 * TaxGuard AI — Staff Access, Invitations, Sessions, MFA Recovery & Super-Admin Audit Routes
 *
 * Implements durable PostgreSQL workflows for staff invitations, membership approvals,
 * session inspection/revocation, MFA recovery with maker-checker separation, and
 * security event queries.
 */

import { MAX_PASSWORD_LENGTH } from '../security/authSecurity';
import { getEffectiveMinPasswordLength } from '../security/passwordPolicy';
import crypto from 'crypto';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent, recordAiSecurityEvent } from '../db/database';
import {
  GOVERNANCE_ADMIN_ROLES,
  GOVERNANCE_READ_ROLES,
  hashPasswordScrypt,
  hashSessionToken,
  requireAal2,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';

export function createStaffAccessRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  // --- Staff Invitations ---
  router.get(
    '/admin/staff/invitations',
    requireRoles(db, GOVERNANCE_READ_ROLES, 'STAFF_INVITATION_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT invitation_id, tenant_id, email, invited_name, role, status, invited_by, expires_at, accepted_at, created_at
         FROM taxguard_staff_invitations
         WHERE tenant_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ invitations: result.rows });
    }
  );

  router.post(
    '/admin/staff/invitations',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'STAFF_INVITATION_CREATE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const email = String(req.body?.email || '').trim().toLowerCase();
      const invitedName = String(req.body?.name || req.body?.invitedName || '').trim();
      const role = String(req.body?.role || 'accountant').trim().toLowerCase();

      if (!email || !email.includes('@') || !invitedName) {
        res.status(400).json({ code: 'INVALID_INVITATION', error: 'Valid email and staff name are required.' });
        return;
      }
      if (!STAFF_WORKFORCE_ROLES.has(role)) {
        res.status(400).json({ code: 'INVALID_STAFF_ROLE', error: 'Role is not an authorized staff role.' });
        return;
      }

      const invitationId = `inv_${crypto.randomUUID()}`;
      const rawToken = `tginv_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + 72 * 3600_000).toISOString();

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_staff_invitations (
            invitation_id, tenant_id, email, invited_name, role, token_hash, invited_by, expires_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [invitationId, actor.tenantId, email, invitedName, role, tokenHash, actor.userId, expiresAt]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'STAFF_INVITATION_CREATED',
          resourceType: 'staff_invitation',
          resourceId: invitationId,
          outcome: 'SUCCESS',
          details: { email, role },
        });
      });

      res.status(201).json({
        invitation: { invitationId, email, invitedName, role, status: 'PENDING', expiresAt },
        ...(process.env.NODE_ENV === 'test' || process.env.VITEST === 'true' ? { invitationToken: rawToken } : {}),
      });
    }
  );

  router.post(
    '/admin/staff/invitations/:id/revoke',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'STAFF_INVITATION_REVOKE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const reason = String(req.body?.reason || 'Revoked by administrator').trim();
      const updated = await db.query(
        `UPDATE taxguard_staff_invitations
         SET status = 'REVOKED', revoked_by = $1, revoke_reason = $2
         WHERE invitation_id = $3 AND tenant_id = $4 AND status = 'PENDING'
         RETURNING invitation_id, status`,
        [actor.userId, reason, req.params.id, actor.tenantId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'INVITATION_NOT_FOUND', error: 'Pending invitation not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'STAFF_INVITATION_REVOKED',
        resourceType: 'staff_invitation',
        resourceId: String(req.params.id),
        outcome: 'SUCCESS',
        details: { reason },
      });
      res.json({ invitation: updated.rows[0] });
    }
  );

  router.post('/staff-access/invitations/accept', async (req: Request, res: Response) => {
    const token = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');
    if (password.length > MAX_PASSWORD_LENGTH) {
      res.status(400).json({ code: 'PASSWORD_TOO_LONG', error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters.` });
      return;
    }
    if (!token || password.length < getEffectiveMinPasswordLength('staff_invitation_accept')) {
      res.status(400).json({
        code: 'INVALID_ACCEPTANCE_PAYLOAD',
        error: `Invitation token and password (minimum ${getEffectiveMinPasswordLength('staff_invitation_accept')} characters) are required.`,
      });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const accepted = await db.withTransaction(async (tx) => {
      const invRes = await tx.query(
        `SELECT invitation_id, tenant_id, email, invited_name, role, status, expires_at
         FROM taxguard_staff_invitations
         WHERE token_hash = $1
         LIMIT 1`,
        [tokenHash]
      );
      const inv = invRes.rows[0];
      if (!inv || inv.status !== 'PENDING' || Date.parse(String(inv.expires_at)) <= Date.now()) {
        return null;
      }

      const userId = `usr_${crypto.randomUUID()}`;
      const passwordHash = hashPasswordScrypt(password);
      await tx.query(
        `INSERT INTO taxguard_users (id, tenant_id, email, name, role, status, password_hash, mfa_enabled)
         VALUES ($1, $2, $3, $4, $5, 'pending_approval', $6, TRUE)`,
        [userId, inv.tenant_id, inv.email, inv.invited_name, inv.role, passwordHash]
      );
      await tx.query(
        `UPDATE taxguard_staff_invitations SET status = 'ACCEPTED', accepted_at = NOW() WHERE invitation_id = $1`,
        [inv.invitation_id]
      );
      await recordAuditEvent(tx, {
        tenantId: String(inv.tenant_id),
        actorUid: userId,
        actorRole: String(inv.role),
        action: 'STAFF_INVITATION_ACCEPTED',
        resourceType: 'staff_invitation',
        resourceId: String(inv.invitation_id),
        outcome: 'SUCCESS',
      });
      return { userId, status: 'pending_approval', email: inv.email, role: inv.role };
    });

    if (!accepted) {
      res.status(400).json({ code: 'INVITATION_INVALID', error: 'Invitation token is invalid or expired.' });
      return;
    }
    res.status(201).json({ member: accepted });
  });

  // --- Member Approval & Status ---
  router.post(
    '/admin/staff/members/:uid/approve',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'STAFF_APPROVE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      if (actor.userId === req.params.uid) {
        res.status(403).json({ code: 'SELF_APPROVAL_PROHIBITED', error: 'Administrators cannot self-approve membership.' });
        return;
      }
      const updated = await db.query(
        `UPDATE taxguard_users
         SET status = 'active', updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, email, name, role, status`,
        [req.params.uid, actor.tenantId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'MEMBER_NOT_FOUND', error: 'Staff member not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'STAFF_MEMBER_APPROVED',
        resourceType: 'user',
        resourceId: String(req.params.uid),
        outcome: 'SUCCESS',
      });
      res.json({ member: updated.rows[0] });
    }
  );

  const handleMemberStatusChange = async (req: Request, res: Response) => {
    const actor = req.auth!;
    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!['active', 'suspended', 'revoked', 'pending_approval'].includes(status)) {
      res.status(400).json({ code: 'INVALID_STATUS', error: 'Invalid user status value.' });
      return;
    }
    const updated = await db.withTransaction(async (tx) => {
      const u = await tx.query(
        `UPDATE taxguard_users SET status = $1, updated_at = NOW()
         WHERE id = $2 AND tenant_id = $3
         RETURNING id, email, name, role, status`,
        [status, req.params.uid, actor.tenantId]
      );
      if (!u.rows[0]) return null;
      if (status === 'suspended' || status === 'revoked') {
        await tx.query(
          `UPDATE taxguard_sessions SET revoked_at = NOW() WHERE user_id = $1 AND tenant_id = $2 AND revoked_at IS NULL`,
          [req.params.uid, actor.tenantId]
        );
      }
      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'USER_STATUS_CHANGED',
        resourceType: 'user',
        resourceId: String(req.params.uid),
        outcome: 'SUCCESS',
        details: { status },
      });
      return u.rows[0];
    });
    if (!updated) {
      res.status(404).json({ code: 'MEMBER_NOT_FOUND', error: 'User not found.' });
      return;
    }
    res.json({ member: updated });
  };

  router.post(
    '/admin/staff/members/:uid/status',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'STAFF_STATUS_DENIED'),
    requireAal2(db),
    handleMemberStatusChange
  );
  router.patch(
    '/admin/users/:uid/status',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'USER_STATUS_DENIED'),
    requireAal2(db),
    handleMemberStatusChange
  );

  // --- Session Management ---
  router.get(
    '/staff/sessions',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'STAFF_SESSION_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT session_id, user_id, role, aal, auth_provider, mfa_verified, created_at, expires_at, revoked_at
         FROM taxguard_sessions
         WHERE tenant_id = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT 50`,
        [actor.tenantId, actor.userId]
      );
      res.json({
        currentSessionId: actor.sessionId,
        sessions: result.rows,
      });
    }
  );

  router.delete(
    '/staff/sessions/:sessionId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'STAFF_SESSION_REVOKE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `UPDATE taxguard_sessions SET revoked_at = NOW()
         WHERE session_id = $1 AND tenant_id = $2 AND user_id = $3 AND revoked_at IS NULL
         RETURNING session_id`,
        [req.params.sessionId, actor.tenantId, actor.userId]
      );
      if (!result.rows[0]) {
        res.status(404).json({ code: 'SESSION_NOT_FOUND', error: 'Active session not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'STAFF_SESSION_REVOKED',
        resourceType: 'user_session',
        resourceId: String(req.params.sessionId),
        outcome: 'SUCCESS',
      });
      res.json({ ok: true, revokedSessionId: req.params.sessionId });
    }
  );

  router.post(
    '/staff/sessions/revoke-others',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'STAFF_SESSION_REVOKE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `UPDATE taxguard_sessions SET revoked_at = NOW()
         WHERE tenant_id = $1 AND user_id = $2 AND session_id <> $3 AND revoked_at IS NULL`,
        [actor.tenantId, actor.userId, actor.sessionId]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'STAFF_OTHER_SESSIONS_REVOKED',
        resourceType: 'user_session',
        resourceId: actor.sessionId,
        outcome: 'SUCCESS',
        details: { revokedCount: result.rowCount },
      });
      res.json({ ok: true, revokedCount: result.rowCount });
    }
  );

  router.post(
    '/admin/staff/members/:uid/revoke-sessions',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'STAFF_MEMBER_REVOKE_SESSIONS_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const reason = String(req.body?.reason || 'Administrative revocation').trim();
      const result = await db.query(
        `UPDATE taxguard_sessions SET revoked_at = NOW()
         WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [actor.tenantId, req.params.uid]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'ADMIN_REVOKED_MEMBER_SESSIONS',
        resourceType: 'user',
        resourceId: String(req.params.uid),
        outcome: 'SUCCESS',
        details: { reason, revokedCount: result.rowCount },
      });
      res.json({ ok: true, revokedCount: result.rowCount });
    }
  );

  router.get(
    '/staff/security-events',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'SECURITY_EVENTS_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const result = await db.query(
        `SELECT event_id, tenant_id, event_type, severity, agent_id, actor_uid, details, created_at
         FROM taxguard_ai_security_events
         WHERE tenant_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [actor.tenantId, limit]
      );
      res.json({ events: result.rows });
    }
  );

  // --- MFA Recovery Requests (Maker-Checker Enforced) ---
  router.get(
    '/admin/staff/mfa-recovery',
    requireRoles(db, GOVERNANCE_READ_ROLES, 'MFA_RECOVERY_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT * FROM taxguard_mfa_recovery_requests WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ recoveries: result.rows });
    }
  );

  router.post(
    '/admin/staff/mfa-recovery',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'MFA_RECOVERY_CREATE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const userId = String(req.body?.userId || '').trim();
      const reason = String(req.body?.reason || '').trim();
      if (!userId || reason.length < 10) {
        res.status(400).json({ code: 'INVALID_MFA_RECOVERY', error: 'userId and reason (min 10 chars) are required.' });
        return;
      }
      const recoveryId = `mfar_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_mfa_recovery_requests (recovery_id, tenant_id, user_id, reason, requested_by)
           VALUES ($1, $2, $3, $4, $5)`,
          [recoveryId, actor.tenantId, userId, reason, actor.userId]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'MFA_RECOVERY_REQUESTED',
          resourceType: 'mfa_recovery',
          resourceId: recoveryId,
          outcome: 'SUCCESS',
          details: { userId, reason },
        });
      });
      res.status(201).json({ recoveryId, status: 'REQUESTED' });
    }
  );

  router.post(
    '/admin/staff/mfa-recovery/:id/approve',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'MFA_RECOVERY_APPROVE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rowRes = await db.query(
        `SELECT recovery_id, requested_by, status FROM taxguard_mfa_recovery_requests WHERE recovery_id = $1 AND tenant_id = $2`,
        [req.params.id, actor.tenantId]
      );
      const rec = rowRes.rows[0];
      if (!rec) {
        res.status(404).json({ code: 'MFA_RECOVERY_NOT_FOUND', error: 'MFA recovery request not found.' });
        return;
      }
      if (rec.requested_by === actor.userId) {
        await recordAiSecurityEvent(db, {
          tenantId: actor.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'HIGH',
          actorUid: actor.userId,
          details: { recoveryId: req.params.id, reason: 'MFA_RECOVERY_SELF_APPROVAL' },
        });
        res.status(403).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: 'An independent administrator must approve an MFA recovery request.',
        });
        return;
      }
      await db.query(
        `UPDATE taxguard_mfa_recovery_requests SET status = 'APPROVED', approved_by = $1, updated_at = NOW() WHERE recovery_id = $2`,
        [actor.userId, req.params.id]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'MFA_RECOVERY_APPROVED',
        resourceType: 'mfa_recovery',
        resourceId: String(req.params.id),
        outcome: 'SUCCESS',
      });
      res.json({ recoveryId: req.params.id, status: 'APPROVED' });
    }
  );

  router.post(
    '/admin/staff/mfa-recovery/:id/complete',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'MFA_RECOVERY_COMPLETE_DENIED'),
    requireAal2(db),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.withTransaction(async (tx) => {
        const resRow = await tx.query(
          `UPDATE taxguard_mfa_recovery_requests
           SET status = 'COMPLETED', completed_by = $1, updated_at = NOW()
           WHERE recovery_id = $2 AND tenant_id = $3 AND status = 'APPROVED'
           RETURNING recovery_id, user_id`,
          [actor.userId, req.params.id, actor.tenantId]
        );
        if (!resRow.rows[0]) return null;
        await tx.query(
          `UPDATE taxguard_sessions SET revoked_at = NOW() WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
          [actor.tenantId, resRow.rows[0].user_id]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'MFA_RECOVERY_COMPLETED',
          resourceType: 'mfa_recovery',
          resourceId: String(req.params.id),
          outcome: 'SUCCESS',
        });
        return resRow.rows[0];
      });
      if (!updated) {
        res.status(409).json({ code: 'MFA_RECOVERY_NOT_APPROVED', error: 'MFA recovery must be APPROVED before completion.' });
        return;
      }
      res.json({ recoveryId: req.params.id, status: 'COMPLETED' });
    }
  );

  router.post(
    '/admin/staff/mfa-recovery/:id/cancel',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'MFA_RECOVERY_CANCEL_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      await db.query(
        `UPDATE taxguard_mfa_recovery_requests SET status = 'CANCELLED', updated_at = NOW()
         WHERE recovery_id = $1 AND tenant_id = $2 AND status IN ('REQUESTED', 'APPROVED')`,
        [req.params.id, actor.tenantId]
      );
      res.json({ recoveryId: req.params.id, status: 'CANCELLED' });
    }
  );

  router.post(
    '/admin/staff/mfa-recovery/:id/retry',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'MFA_RECOVERY_RETRY_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      await db.query(
        `UPDATE taxguard_mfa_recovery_requests SET retry_count = retry_count + 1, status = 'REQUESTED', updated_at = NOW()
         WHERE recovery_id = $1 AND tenant_id = $2`,
        [req.params.id, actor.tenantId]
      );
      res.json({ recoveryId: req.params.id, status: 'REQUESTED' });
    }
  );

  // --- Super Admin Session & Dashboard Audit ---
  router.get(
    '/admin/super-admin/session',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'SUPER_ADMIN_DENIED'),
    (req: Request, res: Response) => {
      const actor = req.auth!;
      res.json({
        session: {
          sessionId: actor.sessionId,
          userId: actor.userId,
          tenantId: actor.tenantId,
          role: actor.role,
          aal: actor.aal,
          authProvider: actor.authProvider,
        },
        secondFactor: actor.aal === 'aal2' ? 'verified' : 'required',
      });
    }
  );

  router.post(
    '/admin/super-admin/dashboard-view',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'SUPER_ADMIN_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const dashboard = String(req.body?.dashboard || 'unknown');
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'SUPER_ADMIN_DASHBOARD_VIEW',
        resourceType: 'dashboard',
        resourceId: dashboard,
        outcome: 'SUCCESS',
      });
      res.json({ ok: true, dashboard });
    }
  );

  return router;
}
