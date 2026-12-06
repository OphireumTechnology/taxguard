import type { DbClient, DbTransaction } from '../db/postgres';
import { newId, sha256Hex } from '../security/authSecurity';

export interface AuditInput {
  tenantId: string;
  category: string;
  action: string;
  actorUid: string;
  actorRole?: string | null;
  clientId?: string | null;
  caseId?: string | null;
  targetId?: string | null;
  details?: Record<string, unknown>;
}

export async function appendAuditLog(
  db: DbClient | DbTransaction,
  input: AuditInput,
): Promise<string> {
  const eventId = newId('evt');
  const prevRes = await db.query<{ payload_hash: string }>(
    `SELECT payload_hash FROM taxguard_audit_log WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [input.tenantId],
  );
  const prevHash = prevRes.rows[0]?.payload_hash ?? null;
  const detailsJson = JSON.stringify(input.details ?? {});
  const payloadHash = sha256Hex(
    `${eventId}:${input.tenantId}:${input.category}:${input.action}:${input.actorUid}:${detailsJson}:${prevHash ?? 'GENESIS'}`,
  );

  await db.query(
    `INSERT INTO taxguard_audit_log (
       event_id, tenant_id, category, action, actor_uid, actor_role, client_id, case_id, target_id, details, payload_hash, prev_hash
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)`,
    [
      eventId,
      input.tenantId,
      input.category.toUpperCase(),
      input.action.toUpperCase(),
      input.actorUid,
      input.actorRole ?? null,
      input.clientId ?? null,
      input.caseId ?? null,
      input.targetId ?? null,
      detailsJson,
      payloadHash,
      prevHash,
    ],
  );

  return eventId;
}

export async function recordSecurityEvent(
  db: DbClient | DbTransaction,
  input: {
    tenantId: string;
    eventType: string;
    severity: 'LOW' | 'MATERIAL' | 'HIGH' | 'CRITICAL';
    agentId?: string | null;
    actorUid?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<string> {
  const eventId = newId('sec');
  await db.query(
    `INSERT INTO taxguard_ai_security_events (event_id, tenant_id, event_type, severity, agent_id, actor_uid, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      eventId,
      input.tenantId,
      input.eventType,
      input.severity,
      input.agentId ?? null,
      input.actorUid ?? null,
      JSON.stringify(input.details ?? {}),
    ],
  );
  await appendAuditLog(db, {
    tenantId: input.tenantId,
    category: 'SECURITY',
    action: input.eventType,
    actorUid: input.actorUid || 'anonymous',
    targetId: input.agentId ?? undefined,
    details: { severity: input.severity, ...(input.details ?? {}) },
  });
  return eventId;
}

export async function executeIdempotent<T>(
  db: DbClient,
  idemKey: string | undefined,
  scope: string,
  fn: () => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T; replayed: boolean }> {
  const cleanKey = (idemKey || '').trim();
  if (!cleanKey) {
    const fresh = await fn();
    return { ...fresh, replayed: false };
  }

  const existing = await db.query<{ response_status: number; response_body: T }>(
    `SELECT response_status, response_body FROM taxguard_idempotency_keys WHERE idem_key = $1 AND scope = $2`,
    [cleanKey, scope],
  );
  if (existing.rows.length > 0) {
    return {
      status: existing.rows[0].response_status,
      body: existing.rows[0].response_body,
      replayed: true,
    };
  }

  const result = await fn();
  if (result.status >= 200 && result.status < 300) {
    await db.query(
      `INSERT INTO taxguard_idempotency_keys (idem_key, scope, response_status, response_body)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (idem_key, scope) DO NOTHING`,
      [cleanKey, scope, result.status, JSON.stringify(result.body)],
    );
  }
  return { ...result, replayed: false };
}
