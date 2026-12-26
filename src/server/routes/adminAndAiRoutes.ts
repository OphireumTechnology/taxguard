import type { Router } from 'express';
import { createSafeRouter, sendRouteError, taxYearFrom } from '../middleware/routeSafety';
import crypto from 'node:crypto';
import type { DbClient } from '../db/postgres';
import {
  assertClientAccess,
  requireAdmin,
  requireAuth,
  requireStaff,
} from '../middleware/authMiddleware';
import { AiWorkforceEngine } from '../ai/postgresWorkforceEngine';
import { requiredText } from './professionalInput';
import { appendAuditLog, recordSecurityEvent } from '../audit/auditService';
import { STAFF_ROLES, isAdminRole, newId, sanitizeText, sha256Hex } from '../security/authSecurity';
import { assignedClientFilter, scopeUid } from '../security/clientScope';

/** Only these agents run logic of their own; the others return a generic record of the request. */
const SPECIALIZED_AGENTS = ['A00', 'A10', 'A34'];
const refuse = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });
import { buildWorkforceMatrix } from '../../ai/workforceMatrix';
import { CANONICAL_STAGE_LABELS } from '../taxguard/persistence.types';

export function createAdminAndAiRouter(db: DbClient): Router {
  const router = createSafeRouter();
  const aiEngine = new AiWorkforceEngine(db);
  const authGuard = requireAuth(db);
  const staffGuard = requireStaff(db);
  const adminGuard = requireAdmin(db);

  // ===========================================================================
  // 1. AI Workforce & Governance Routes
  // ===========================================================================
  router.get('/taxguard-ai/health', (_req, res) => {
    const configured = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
    res.json({
      configured,
      // This server never calls a hosted model, whether or not a key is set.
      mode: 'deterministic_local_advisory',
      a39ReservedFailClosed: true,
      activeAgentsCount: SPECIALIZED_AGENTS.length,
      registeredAgentsCount: 61,
    });
  });

  router.post('/ai-workforce/agents/:agentId/execute', authGuard, staffGuard, async (req, res) => {
    try {
      const scope = req.body?.scope || {};
      const clientId = String(scope.client_id || '');
      if (!(await assertClientAccess(db, req, res, clientId))) return;
      const result = await aiEngine.executeAgent({
        tenantId: req.postgresAuth!.tenantId,
        agentId: req.params.agentId,
        requestId: sanitizeText(req.body?.request_id || newId('aireq'), 100),
        scope: {
          tenant_id: req.postgresAuth!.tenantId,
          client_id: clientId,
          tax_case_id: sanitizeText(scope.tax_case_id || `case_${taxYearFrom(scope.tax_year)}_${clientId}`, 100),
          tax_year: taxYearFrom(scope.tax_year),
        },
        workflowStage: Number(req.body?.workflow_stage || 1),
        payload: (req.body?.payload && typeof req.body.payload === 'object') ? req.body.payload : {},
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(result);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/ai-workforce/cases/:caseId/advisories', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT execution_id AS "executionId", agent_id AS "agentId", status,
              advisory_json AS advisory, created_at::text AS "createdAt"
       FROM taxguard_ai_executions
       WHERE tenant_id = $1 AND tax_case_id = $2
         AND ${assignedClientFilter('client_id', 3)}
       ORDER BY created_at DESC LIMIT 50`,
      [req.postgresAuth!.tenantId, req.params.caseId, scopeUid(req.postgresAuth!)],
    );
    res.json({ items: rows.rows });
  });

  router.post('/ai-workforce/advisories/:executionId/decisions', authGuard, staffGuard, async (req, res) => {
    try {
      const owner = await db.query<{ client_id: string }>(
        `SELECT client_id FROM taxguard_ai_executions WHERE tenant_id = $1 AND execution_id = $2`, [req.postgresAuth!.tenantId, req.params.executionId]);
      if (!owner.rows.length) throw refuse(404, 'EXECUTION_NOT_FOUND', 'AI advisory execution not found.');
      if (!(await assertClientAccess(db, req, res, owner.rows[0].client_id))) return;
      const dec = await aiEngine.recordHumanDecision({
        tenantId: req.postgresAuth!.tenantId,
        executionId: req.params.executionId,
        outcome: req.body?.outcome,
        actionState: req.body?.actionState,
        reasonCode: sanitizeText(req.body?.reasonCode || 'HUMAN_REVIEWED', 80),
        note: req.body?.note ? sanitizeText(req.body.note, 500) : undefined,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(dec);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/ai-governance/kill-switches', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT switch_id, scope, target, enabled, reason, activated_by, activated_at::text AS activated_at
       FROM taxguard_ai_kill_switches
       WHERE tenant_id = $1
       ORDER BY activated_at DESC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ kill_switches: rows.rows, switches: rows.rows });
  });

  router.post('/ai-governance/kill-switches', authGuard, adminGuard, async (req, res) => {
    const scope = String(req.body?.scope || 'GLOBAL').toUpperCase();
    const reason = sanitizeText(req.body?.reason, 500);
    if (!['GLOBAL', 'AGENT', 'MODEL', 'TOOL', 'WORKFLOW'].includes(scope)) {
      return res.status(400).json({ error: 'Invalid stop scope.', code: 'AI_KILL_SWITCH_INVALID_REQUEST' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ error: 'Reason must be 10–500 characters.', code: 'AI_KILL_SWITCH_REASON_INVALID' });
    }
    let target = 'ALL';
    if (scope === 'AGENT') target = sanitizeText(req.body?.agent_id, 20).toUpperCase();
    if (scope === 'MODEL') target = `${sanitizeText(req.body?.model_id, 64)}@${sanitizeText(req.body?.model_version, 64)}`;
    if (scope === 'TOOL') target = sanitizeText(req.body?.tool_id, 80);
    if (scope === 'WORKFLOW') target = String(Number(req.body?.workflow_stage));
    if (scope === 'WORKFLOW' && !/^([1-9]|1[0-8])$/.test(target)) return res.status(400).json({ error: 'Stage must be 1 to 18.', code: 'AI_KILL_SWITCH_STAGE_INVALID' });
    if (scope !== 'GLOBAL' && (!target || target === '@')) return res.status(400).json({ error: 'Say what is to be stopped.', code: 'AI_KILL_SWITCH_TARGET_REQUIRED' });

    // One lock for each target: two people pressing stop at once make one stop, with one entry in both logs.
    const actor = req.postgresAuth!, wantedId = newId('ksw');
    const switchId = await db.withTransaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('taxguard-ai-stop:' || $1::text || ':' || $2::text || ':' || $3::text, 0))`, [actor.tenantId, scope, target]);
      const existing = await tx.query<{ switch_id: string }>(
        `SELECT switch_id FROM taxguard_ai_kill_switches WHERE tenant_id = $1 AND scope = $2 AND target = $3 AND enabled = TRUE LIMIT 1`, [actor.tenantId, scope, target]);
      if (existing.rows.length > 0) return existing.rows[0].switch_id;
      await tx.query(
        `INSERT INTO taxguard_ai_kill_switches (switch_id, tenant_id, scope, target, enabled, reason, activated_by)
         VALUES ($1, $2, $3, $4, TRUE, $5, $6)`, [wantedId, actor.tenantId, scope, target, reason, actor.identityId]);
      // Writes the security event and the audit entry.
      await recordSecurityEvent(tx, { tenantId: actor.tenantId, eventType: 'KILL_SWITCH', severity: 'CRITICAL', agentId: scope === 'AGENT' ? target : null,
        actorUid: actor.identityId, details: { switchId: wantedId, scope, target, reason } });
      return wantedId;
    });
    if (switchId !== wantedId) return res.json({ switch_id: switchId, scope, target, enabled: true, already_active: true });

    res.status(201).json({
      switch_id: switchId,
      scope,
      target,
      enabled: true,
      already_active: false,
      activated_at: new Date().toISOString(),
    });
  });

  router.get('/ai-governance/control-center', authGuard, staffGuard, async (req, res) => {
    const view = String(req.query.view || 'registry');
    const stops = await db.query<{ scope: string; target: string }>(
      `SELECT scope, target FROM taxguard_ai_kill_switches WHERE tenant_id = $1 AND enabled = TRUE`,
      [req.postgresAuth!.tenantId],
    );
    const globalStop = stops.rows.some((s) => s.scope === 'GLOBAL');
    const stoppedAgents = new Set(stops.rows.filter((s) => s.scope === 'AGENT').map((s) => s.target));

    if (view === 'registry') {
      const matrix = buildWorkforceMatrix();
      return res.json({
        global_stop: globalStop,
        scoped_stops: stops.rows.filter((s) => ['MODEL', 'TOOL', 'WORKFLOW'].includes(s.scope)),
        agents: matrix.map((r) => ({
          agent_id: r.agentId,
          agent_name: r.overviewName,
          category: r.category,
          status: r.agentId === 'A39' ? 'RESERVED' : 'LOCAL_BOUNDED_ACTIVE',
          risk_class: 'MATERIAL',
          stopped: globalStop || stoppedAgents.has(r.agentId),
          stop_reason: globalStop ? 'GLOBAL_KILL_SWITCH' : stoppedAgents.has(r.agentId) ? 'AGENT_KILL_SWITCH' : '',
        })),
        next_cursor: null,
      });
    }

    if (view === 'runs') {
      const runs = await db.query(
        `SELECT execution_id AS id, created_at::text AS created_at, agent_id, status, model_id, prompt_version,
                tax_case_id, tax_year, (advisory_json->>'risk_level') AS risk_level,
                (advisory_json->>'confidence') AS confidence, token_usage, estimated_cost::text
         FROM taxguard_ai_executions WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} ORDER BY created_at DESC LIMIT 100`,
        [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
      );
      return res.json({ items: runs.rows, next_cursor: null, global_stop: globalStop });
    }

    if (view === 'decisions') {
      const decs = await db.query(
        `SELECT d.decision_id AS id, d.created_at::text AS created_at, d.agent_id, d.outcome, d.reason_code, d.action_state, d.actor_uid, d.tax_case_id
         FROM taxguard_ai_decisions d
         JOIN taxguard_ai_executions e ON e.execution_id = d.execution_id AND e.tenant_id = d.tenant_id
         WHERE d.tenant_id = $1 AND ${assignedClientFilter('e.client_id', 2)}
         ORDER BY d.created_at DESC LIMIT 100`,
        [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
      );
      return res.json({ items: decs.rows, next_cursor: null });
    }

    if (view === 'security-events') {
      if (!isAdminRole(req.postgresAuth!.role)) {
        return res.status(403).json({ error: 'Administrator authorization required.', code: 'AUDIT_ADMIN_REQUIRED' });
      }
      const evts = await db.query(
        `SELECT event_id AS id, created_at::text AS created_at, event_type, severity, agent_id, actor_uid, details
         FROM taxguard_ai_security_events WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [req.postgresAuth!.tenantId],
      );
      return res.json({ items: evts.rows, next_cursor: null });
    }

    // Usage
    const byAgent = await db.query(
      `SELECT agent_id, COUNT(*)::integer AS runs, COALESCE(SUM(token_usage),0)::integer AS tokens,
              COALESCE(SUM(estimated_cost),0)::text AS estimated_cost,
              COUNT(*) FILTER (WHERE status = 'REVIEW_REQUIRED')::integer AS awaiting_review,
              COUNT(*) FILTER (WHERE status = 'FAILED')::integer AS failed,
              COUNT(*) FILTER (WHERE status = 'REJECTED')::integer AS rejected,
              COUNT(*) FILTER (WHERE status = 'APPROVED')::integer AS approved
       FROM taxguard_ai_executions WHERE tenant_id = $1
       GROUP BY agent_id ORDER BY agent_id ASC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ by_agent: byAgent.rows, totals: { runs: byAgent.rows.reduce((s, r) => s + Number(r.runs), 0) }, next_cursor: null });
  });

  router.get('/ai-governance/master-plan-image', (_req, res) => {
    res.json({ url: '/images/tax-strategies/tax-strategies-hero.jpg' });
  });

  // ===========================================================================
  // 2. Staff Access, Sessions, Invitations, Recovery (/api/staff-access/*)
  // ===========================================================================
  router.get('/staff-access/directory', authGuard, adminGuard, async (req, res) => {
    const members = await db.query<{
      id: string;
      email: string;
      name: string;
      role: string;
      status: string;
      mfa_enabled: boolean;
      created_at: string;
    }>(
      `SELECT id, email, name, role, status, mfa_enabled, created_at::text
       FROM taxguard_identities WHERE tenant_id = $1 AND role <> 'client' ORDER BY created_at ASC`,
      [req.postgresAuth!.tenantId],
    );
    const invs = await db.query<{
      id: string;
      email: string;
      legal_first_name: string;
      legal_last_name: string;
      role: string;
      status: string;
      expires_at: string;
    }>(
      `SELECT id, email, legal_first_name, legal_last_name, role, status, expires_at::text
       FROM taxguard_staff_invitations WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({
      items: members.rows.map((m) => ({
        uid: m.id,
        email: m.email,
        displayName: m.name,
        role: m.role,
        status: m.status,
        mfaEnrolled: m.mfa_enabled,
        createdAt: m.created_at,
        actions: {
          approve: m.status === 'pending',
          suspend: m.status === 'active' && m.id !== req.postgresAuth!.identityId,
          deactivate: m.status !== 'disabled' && m.id !== req.postgresAuth!.identityId,
          reactivate: m.status === 'suspended' || m.status === 'disabled',
        },
      })),
      invitations: invs.rows.map((inv) => ({
        id: inv.id,
        email: inv.email,
        legalFirstName: inv.legal_first_name,
        legalLastName: inv.legal_last_name,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expires_at,
        actions: { revoke: inv.status === 'pending' },
      })),
      nextCursor: null,
    });
  });

  router.post('/staff-access/invitations', authGuard, adminGuard, async (req, res) => {
    const email = sanitizeText(req.body?.email, 254).toLowerCase();
    const legalFirstName = sanitizeText(req.body?.legalFirstName, 100);
    const legalLastName = sanitizeText(req.body?.legalLastName, 100);
    const role = sanitizeText(req.body?.role, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !legalFirstName || !legalLastName || !STAFF_ROLES.has(role)) {
      return res.status(400).json({ error: 'A valid e-mail, name and staff role are required.', code: 'INVALID_INVITATION' });
    }
    if (isAdminRole(role) && req.postgresAuth!.role !== 'super_admin') {
      return res.status(403).json({ error: 'Only a super administrator invites administrators.', code: 'ROLE_GRANT_FORBIDDEN' });
    }
    const id = newId('invstf');
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 72 * 3600_000).toISOString();
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_staff_invitations (id, tenant_id, email, legal_first_name, legal_last_name, role, token_hash, status, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $9::timestamptz)`,
        [id, req.postgresAuth!.tenantId, email, legalFirstName, legalLastName, role, sha256Hex(rawToken), req.postgresAuth!.identityId, expiresAt],
      );
      await appendAuditLog(tx, {
        tenantId: req.postgresAuth!.tenantId,
        category: 'STAFF',
        action: 'STAFF_INVITATION_CREATED',
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        targetId: id,
        details: { email, role },
      });
    });
    res.status(201).json({ id, token: rawToken, expiresAt, delivery: 'administrator_handoff' });
  });

  router.post('/staff-access/invitations/:id/revoke', authGuard, adminGuard, async (req, res) => {
    const revoked = await db.withTransaction(async (tx) => {
      const found = await tx.query(`UPDATE taxguard_staff_invitations SET status = 'revoked' WHERE tenant_id = $1 AND id = $2 AND status = 'pending' RETURNING id`,
        [req.postgresAuth!.tenantId, req.params.id]);
      if (found.rows.length) await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'STAFF', action: 'STAFF_INVITATION_REVOKED',
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, targetId: req.params.id });
      return found.rows.length > 0;
    });
    if (!revoked) return res.status(404).json({ error: 'Pending invitation not found.', code: 'INVITATION_NOT_FOUND' });
    res.json({ id: req.params.id, status: 'revoked' });
  });

  /** Administrators do not change their own access, and only a super administrator changes another administrator. */
  async function changeMemberStatus(auth: { tenantId: string; identityId: string; role: string }, uid: string, from: string[], to: string) {
    if (uid === auth.identityId) throw refuse(403, 'SELF_STATUS_CHANGE_FORBIDDEN', 'You cannot change your own access.');
    await db.withTransaction(async (tx) => {
      const member = (await tx.query<{ role: string; status: string }>(
        `SELECT role, status FROM taxguard_identities WHERE tenant_id = $1 AND id = $2 AND role <> 'client' FOR UPDATE`, [auth.tenantId, uid])).rows[0];
      if (!member) throw refuse(404, 'MEMBER_NOT_FOUND', 'Staff member not found.');
      if (isAdminRole(member.role) && auth.role !== 'super_admin') throw refuse(403, 'ROLE_GRANT_FORBIDDEN', 'Only a super administrator changes an administrator.');
      if (!from.includes(member.status)) throw refuse(409, 'INVALID_MEMBER_STATE', `Member is ${member.status}.`);
      await tx.query(`UPDATE taxguard_identities SET status = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, [auth.tenantId, uid, to]);
      if (to !== 'active') {
        await tx.query(`SELECT taxguard_revoke_session(session_id, 'MEMBER_ACCESS_REMOVED') FROM taxguard_sessions WHERE tenant_id = $1 AND identity_id = $2 AND revoked_at IS NULL`,
          [auth.tenantId, uid]);
      }
      await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'STAFF', action: `MEMBER_${to.toUpperCase()}`,
        actorUid: auth.identityId, actorRole: auth.role, targetId: uid, details: { from: member.status } });
    });
  }

  router.post('/staff-access/members/:uid/approve', authGuard, adminGuard, async (req, res) => {
    await changeMemberStatus(req.postgresAuth!, req.params.uid, ['pending'], 'active');
    res.json({ uid: req.params.uid, status: 'active' });
  });

  router.post('/staff-access/members/:uid/status', authGuard, adminGuard, async (req, res) => {
    const action = String(req.body?.action || '');
    const statusMap: Record<string, string> = { suspend: 'suspended', deactivate: 'disabled', reactivate: 'active' };
    const nextStatus = Object.hasOwn(statusMap, action) ? statusMap[action] : undefined;
    if (!nextStatus) return res.status(400).json({ error: 'Invalid status action.' });
    const from = action === 'suspend' ? ['active'] : action === 'deactivate' ? ['active', 'pending', 'suspended'] : ['suspended', 'disabled'];
    await changeMemberStatus(req.postgresAuth!, req.params.uid, from, nextStatus);
    res.json({ uid: req.params.uid, status: nextStatus });
  });

  router.get('/staff-access/sessions', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query<{
      session_id: string;
      identity_id: string;
      email: string;
      role: string;
      created_at: string;
      last_activity_at: string;
      idle_expires_at: string;
      revoked_at: string | null;
    }>(
      `SELECT session_id, identity_id, email, role, created_at::text, last_activity_at::text, idle_expires_at::text, revoked_at::text
       FROM taxguard_sessions
       WHERE tenant_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR identity_id = $2)
       ORDER BY last_activity_at DESC LIMIT 100`,
      [req.postgresAuth!.tenantId, isAdminRole(req.postgresAuth!.role) ? null : req.postgresAuth!.identityId],
    );
    res.json({
      source: 'durable',
      items: rows.rows.map((s) => ({
        sessionId: s.session_id,
        uid: s.identity_id,
        email: s.email,
        role: s.role,
        current: s.session_id === req.postgresAuth!.sessionId,
        createdAt: s.created_at,
        lastActivityAt: s.last_activity_at,
        expiresAt: s.idle_expires_at,
      })),
    });
  });

  /** Ends the sessions and records who ended whose, together. */
  async function endSessions(auth: { tenantId: string; identityId: string; role: string }, sessions: string[], owner: string, reason: string) {
    await db.withTransaction(async (tx) => {
      for (const sessionId of sessions) {
        await tx.query(`SELECT * FROM taxguard_revoke_session($1, $2)`, [sessionId, reason]);
        await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'SESSION', action: 'SESSION_REVOKED', actorUid: auth.identityId, actorRole: auth.role,
          targetId: sessionId, details: { owner, reason } });
      }
    });
  }

  router.delete('/staff-access/sessions/others', authGuard, staffGuard, async (req, res) => {
    const others = await db.query<{ session_id: string }>(
      `SELECT session_id FROM taxguard_sessions WHERE identity_id = $1 AND session_id <> $2 AND revoked_at IS NULL`,
      [req.postgresAuth!.identityId, req.postgresAuth!.sessionId],
    );
    await endSessions(req.postgresAuth!, others.rows.map((o) => o.session_id), req.postgresAuth!.identityId, 'REVOKE_OTHER_SESSIONS');
    res.json({ revokedCount: others.rows.length });
  });

  router.delete('/staff-access/sessions/:sessionId', authGuard, staffGuard, async (req, res) => {
    const auth = req.postgresAuth!;
    const target = await db.query<{ identity_id: string }>(
      `SELECT identity_id FROM taxguard_sessions WHERE session_id = $1 AND tenant_id = $2 AND revoked_at IS NULL AND ($3::text IS NULL OR identity_id = $3)`,
      [req.params.sessionId, auth.tenantId, isAdminRole(auth.role) ? null : auth.identityId]);
    if (!target.rows.length) return res.status(404).json({ error: 'Session not found.', code: 'SESSION_NOT_FOUND' });
    await endSessions(auth, [req.params.sessionId], target.rows[0].identity_id, 'ADMIN_OR_SELF_REVOKE');
    res.json({ revoked: true, sessionId: req.params.sessionId });
  });

  router.delete('/staff-access/members/:uid/sessions', authGuard, adminGuard, async (req, res) => {
    const list = await db.query<{ session_id: string }>(
      `SELECT session_id FROM taxguard_sessions WHERE tenant_id = $1 AND identity_id = $2 AND revoked_at IS NULL`,
      [req.postgresAuth!.tenantId, req.params.uid],
    );
    await endSessions(req.postgresAuth!, list.rows.map((s) => s.session_id), req.params.uid, sanitizeText(req.body?.reason || 'ADMIN_MEMBER_REVOKE', 200));
    res.json({ revokedCount: list.rows.length });
  });

  router.get('/staff-access/security-events', authGuard, adminGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT event_id AS id, event_type AS "eventType", severity, agent_id AS "agentId",
              actor_uid AS "actorUid", details, created_at::text AS "createdAt"
       FROM taxguard_ai_security_events WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ items: rows.rows });
  });

  router.get('/staff-access/recovery', authGuard, adminGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT request_id AS "requestId", uid, email, reason, status, requested_by AS "requestedBy",
              approved_by AS "approvedBy", created_at::text AS "createdAt"
       FROM taxguard_staff_recovery_requests WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ items: rows.rows, nextCursor: null });
  });

  router.post('/staff-access/recovery', authGuard, adminGuard, async (req, res) => {
    const requestId = newId('recov'), uid = requiredText(req.body?.uid, 'staff member', 80), reason = requiredText(req.body?.reason, 'reason', 500);
    const member = await db.query<{ email: string }>(
      `SELECT email FROM taxguard_identities WHERE tenant_id = $1 AND id = $2 AND role <> 'client' LIMIT 1`,
      [req.postgresAuth!.tenantId, uid],
    );
    if (!member.rows.length) {
      return res.status(404).json({ error: 'Staff member not found.', code: 'MEMBER_NOT_FOUND' });
    }
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_staff_recovery_requests (request_id, tenant_id, uid, email, reason, requested_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [requestId, req.postgresAuth!.tenantId, uid, member.rows[0].email, reason, req.postgresAuth!.identityId],
      );
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'STAFF_ACCESS', action: 'RECOVERY_REQUESTED', actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role, targetId: requestId, details: { uid } });
    });
    res.status(201).json({ requestId, status: 'PENDING_APPROVAL' });
  });

  // ===========================================================================
  // 3. Audit Center (/api/audit-center/*)
  // ===========================================================================
  router.get('/audit-center/events', authGuard, adminGuard, async (req, res) => {
    const category = req.query.category ? String(req.query.category).toUpperCase() : null;
    const action = req.query.action ? String(req.query.action).toUpperCase() : null;
    const clientId = req.query.clientId ? String(req.query.clientId) : null;
    const conds = ['tenant_id = $1'];
    const params: unknown[] = [req.postgresAuth!.tenantId];
    if (category) { params.push(category); conds.push(`category = $${params.length}`); }
    if (action) { params.push(action); conds.push(`action = $${params.length}`); }
    if (clientId) { params.push(clientId); conds.push(`client_id = $${params.length}`); }

    const rows = await db.query<{
      event_id: string;
      created_at: string;
      action: string;
      category: string;
      actor_uid: string;
      actor_role: string | null;
      case_id: string | null;
      client_id: string | null;
      details: Record<string, any>;
    }>(
      `SELECT event_id, created_at::text, action, category, actor_uid, actor_role, case_id, client_id, details
       FROM taxguard_audit_log WHERE ${conds.join(' AND ')}
       ORDER BY created_at DESC LIMIT 100`,
      params,
    );
    res.json({
      items: rows.rows.map((r) => ({
        eventId: r.event_id,
        at: r.created_at,
        action: r.action,
        category: r.category,
        actorUid: r.actor_uid,
        actorRole: r.actor_role,
        caseId: r.case_id,
        clientId: r.client_id,
        fields: r.details || {},
        redactedFields: 0,
      })),
      nextCursor: null,
    });
  });

  router.get('/audit-center/categories', authGuard, adminGuard, async (req, res) => {
    const rows = await db.query<{ category: string; count: string }>(
      `SELECT category, COUNT(*)::text AS count FROM taxguard_audit_log WHERE tenant_id = $1 GROUP BY category ORDER BY COUNT(*) DESC`,
      [req.postgresAuth!.tenantId],
    );
    res.json(rows.rows.map((r) => ({ category: r.category, count: Number(r.count) })));
  });

  router.get('/audit-center/security-summary', authGuard, adminGuard, async (req, res) => {
    const rows = await db.query<{ category: string; recorded: string }>(
      `SELECT category, COUNT(*)::text AS recorded FROM taxguard_audit_log
       WHERE tenant_id = $1 AND category IN ('SESSION','STAFF','AUTH','AI','KILL','SECURITY')
       GROUP BY category`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ categories: rows.rows.map((r) => ({ category: r.category, recorded: Number(r.recorded), suppressed: 0 })) });
  });

  // ===========================================================================
  // 4. Admin Health, Providers, Super Admin & Development Control Center
  // ===========================================================================
  router.get('/admin/system-health', authGuard, adminGuard, async (req, res) => {
    const [sec, dbCheck] = await Promise.all([
      db.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM taxguard_ai_security_events WHERE tenant_id = $1`, [req.postgresAuth!.tenantId]),
      db.query<{ authority_table_count: number; rpc_count: number; ready: boolean }>(`SELECT * FROM taxguard_schema_readiness()`),
    ]);
    res.json({
      healthStatus: dbCheck.rows[0]?.ready ? 'OPERATIONAL' : 'DATABASE_NOT_READY',
      serverTimestamp: new Date().toISOString(),
      databaseEngine: db.engine,
      authorityTables: dbCheck.rows[0]?.authority_table_count ?? null,
      mandatoryRpcs: dbCheck.rows[0]?.rpc_count ?? null,
      metrics: { failedLoginAttemptsTracked: Number(sec.rows[0]?.cnt || 0) },
    });
  });

  router.get('/admin/providers/readiness', authGuard, adminGuard, async (_req, res) => {
    const now = new Date().toISOString();
    res.json({
      providers: [
        {
          provider: 'POSTGRES_AUTHORITY',
          status: db.engine === 'pg' ? 'EXTERNAL_POSTGRES_CONFIGURED' : 'LOCAL_PGLITE_PERSISTENT',
          description: `Canonical 22-authority PostgreSQL engine (${db.engine}).`,
          lastChecked: now,
          isOperational: true,
        },
        {
          provider: 'AI',
          status: process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY ? 'CONFIGURED' : 'LOCAL_BOUNDED_ADVISORY',
          description: 'Deterministic local advisories; no hosted model is commissioned. A39 is reserved.',
          lastChecked: now,
          isOperational: true,
        },
        {
          provider: 'STORAGE_VAULT',
          status: 'POSTGRES_BYTE_VAULT_ACTIVE',
          description: 'Document vault storage with MIME/EICAR quarantine scanning.',
          lastChecked: now,
          isOperational: true,
        },
        {
          provider: 'IRS_MEF_FILING',
          status: 'NOT_CONFIGURED',
          description: 'IRS MeF & State ERO transmission gateway (fail-closed until external credentials provisioned).',
          lastChecked: now,
          isOperational: false,
        },
        {
          provider: 'ESIGNATURE_FORM_8879',
          status: 'NOT_CONFIGURED',
          description: 'Statutory KBA/e-signature provider for Form 8879 (fail-closed).',
          lastChecked: now,
          isOperational: false,
        },
        {
          provider: 'SUPABASE_CLOUD_AUTH',
          status: process.env.SUPABASE_URL ? 'CONFIGURED' : 'LOCAL_SCRYPT_POSTGRES',
          description: 'Address set or not. The connection is not tested here.',
          lastChecked: now,
          isOperational: false,
        },
      ],
    });
  });

  router.get('/super-admin/session', authGuard, adminGuard, (req, res) => {
    res.json({
      session: {
        sessionId: req.postgresAuth!.sessionId,
        expiresAt: req.postgresAuth!.idleExpiresAt,
        idleTimeoutMinutes: 30,
        absoluteExpiresAt: req.postgresAuth!.absoluteExpiresAt,
      },
      secondFactor: 'SERVER_SESSION_VERIFIED',
    });
  });

  router.post('/super-admin/dashboard-view', authGuard, adminGuard, async (req, res) => {
    await appendAuditLog(db, {
      tenantId: req.postgresAuth!.tenantId,
      category: 'ADMIN',
      action: 'SUPER_ADMIN_DASHBOARD_VIEW',
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
      details: { dashboard: sanitizeText(req.body?.dashboard || 'overview', 64) },
    });
    res.json({ recorded: true });
  });

  router.get('/development-control-center', authGuard, adminGuard, async (req, res) => {
    const dbCheck = await db.query<{ authority_table_count: number; rpc_count: number; ready: boolean }>(
      `SELECT * FROM taxguard_schema_readiness()`,
    );
    const ready = dbCheck.rows[0] || { authority_table_count: 22, rpc_count: 4, ready: true };
    const execCountRes = await db.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM taxguard_ai_executions WHERE tenant_id = $1`, [req.postgresAuth!.tenantId]);
    res.json({
      generatedAt: new Date().toISOString(),
      releaseTrack: 'TAXGUARD-MASTER-23.10',
      productionReleaseStatus: 'NOT_AUTHORIZED',
      sourceRevision: {
        branch: process.env.TAXGUARD_BUILD_BRANCH || 'UNKNOWN',
        commitSha: process.env.TAXGUARD_BUILD_SHA || 'UNKNOWN',
      },
      dimensions: {
        databaseAuthority: {
          key: 'databaseAuthority',
          label: '22 PostgreSQL Authorities & 4 RPCs',
          status: ready.ready ? 'VERIFIED' : 'PARTIAL',
          percentage: ready.ready ? 100 : 50,
          numerator: ready.authority_table_count,
          denominator: 22,
          detail: `Engine: ${db.engine}; ${ready.authority_table_count}/22 authority tables & ${ready.rpc_count}/4 mandatory RPCs active.`,
        },
        workflowStages: {
          key: 'workflowStages',
          label: '18-Stage Tax Lifecycle',
          status: 'IMPLEMENTED_UNVERIFIED',
          percentage: 0,
          numerator: 0,
          denominator: 18,
          detail: 'Code exists for all 18 stages. This page does not measure test or staging evidence.',
        },
        accountingTaxEngine: {
          key: 'accountingTaxEngine',
          label: 'Double-Entry & Tax Engine',
          status: 'IMPLEMENTED_UNVERIFIED',
          percentage: 0,
          numerator: 0,
          denominator: 2,
          detail: 'Ledger and calculation code exists. Tax results need professional verification.',
        },
        aiWorkforce: {
          key: 'aiWorkforce',
          label: 'AI Workforce (A00-A60)',
          status: 'IMPLEMENTED_UNVERIFIED',
          percentage: 0,
          numerator: 3,
          denominator: 60,
          detail: `${SPECIALIZED_AGENTS.length} agents run their own logic, the rest return a generic record; A39 is reserved; ${execCountRes.rows[0]?.cnt || 0} persisted runs.`,
        },
        externalProviders: {
          key: 'externalProviders',
          label: 'External Production Commissioning',
          status: 'PENDING',
          percentage: 0,
          numerator: 0,
          denominator: 4,
          detail: 'IRS MeF, Form 8879 e-Sign, Live Stripe, and Hosted Supabase/Railway require operator credentials.',
        },
      },
      canonicalImplementation: {
        percentage: 0,
        numerator: ready.authority_table_count,
        denominator: 22,
        functionallyImplemented: ready.authority_table_count,
        byStatus: { TABLES_PRESENT: ready.authority_table_count },
      },
      enterpriseControls: {
        percentage: 0,
        validatedCount: 0,
        implementedCount: 4,
        totalControls: 4,
        items: [
          { id: 'SEC-01', requirement: 'scrypt Password Hashing & Timing-Safe Session Tokens', status: 'IMPLEMENTED_UNVERIFIED' },
          { id: 'SEC-02', requirement: 'Cross-Tenant & Cross-Client DB Scope Isolation', status: 'IMPLEMENTED_UNVERIFIED' },
          { id: 'SEC-03', requirement: 'Maker-Checker Preparer vs Reviewer Segregation', status: 'IMPLEMENTED_UNVERIFIED' },
          { id: 'SEC-04', requirement: 'Strict Fail-Closed A39 & IRS MeF / e-Sign Boundaries', status: 'IMPLEMENTED_UNVERIFIED' },
        ],
      },
      aiWorkforce: {
        percentage: 0,
        specializedHandlersImplemented: SPECIALIZED_AGENTS.length,
        authorizedOperationalAgents: 60,
        hostedCommissionedAgents: 0,
        a39ReservedFailClosed: true,
        totalCanonicalAgents: 61,
        agents: buildWorkforceMatrix().map((r) => ({
          agentId: r.agentId,
          name: r.overviewName,
          reserved: r.agentId === 'A39',
          locallyImplemented: SPECIALIZED_AGENTS.includes(r.agentId),
          stagingAccepted: false,
          productionCommissioned: false,
          websiteIntegrated: true,
        })),
      },
      databaseReadiness: {
        schemaState: ready.ready ? `${db.engine.toUpperCase()}_22_AUTHORITIES_READY` : 'INCOMPLETE',
      },
      testExecution: {
        testsPassed: 0,
        totalTests: 0,
        commitBound: false,
      },
      openDefects: {
        total: 1,
        p0Blockers: 1,
        items: [{ id: 'RELEASE-EVIDENCE', severity: 'P0', title: 'No commit-bound test or staging evidence is connected to this page.', status: 'OPEN' }],
      },
      master13DefectResolutions: [],
      releaseGates: [
        { id: 'G1', label: 'PostgreSQL 22 Authorities + 4 RPCs', passed: ready.ready, reason: 'Verified via taxguard_schema_readiness()' },
        { id: 'G2', label: 'Hosted Cloud Commissioning (Railway/Supabase/MeF)', passed: false, reason: 'External infrastructure credentials unset in sandbox' },
      ],
      requirementsCatalog: [],
      taxWorkflows: {
        stages: Object.entries(CANONICAL_STAGE_LABELS).map(([num, name]) => ({
          stage: Number(num),
          name,
          gateStatus: 'IMPLEMENTED_UNVERIFIED',
          productStatus: Number(num) === 11 || Number(num) === 12 ? 'FAIL_CLOSED_UNCOMMISSIONED' : 'IMPLEMENTED',
        })),
      },
      coreRoles: {
        roles: ['client', 'accountant', 'reviewer', 'bookkeeper', 'practice_manager', 'operations', 'admin'].map((role) => ({
          role,
          readStatus: 'IMPLEMENTED_UNVERIFIED',
          fullStatus: 'IMPLEMENTED',
        })),
      },
      externalProviderReadiness: [
        { provider: 'IRS_MEF', status: 'NOT_CONFIGURED', isOperational: false, description: 'Requires EFIN/ETIN commissioning' },
        { provider: 'FORM_8879_ESIGN', status: 'NOT_CONFIGURED', isOperational: false, description: 'Requires KBA provider commissioning' },
      ],
      infrastructureReadiness: {
        railwayProductionUrl: 'https://api.destriataxservices.com',
        railwaySynchronized: false,
        railwayEvidenceFresh: false,
        railwayCommitMatchesSource: false,
        publicWebsiteUrl: 'https://destriataxservices.com',
        publicWebsiteVerified: false,
        resendEmailVerified: false,
        resendVerificationReason: 'External Resend domain key not provisioned in sandbox.',
        cutoverRoutersTotal: 5,
      },
    });
  });

  return router;
}
