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
  // The predecessor is read and the successor written under one lock per firm, so the chain cannot fork.
  if ('withTransaction' in db) return db.withTransaction((tx) => appendAuditLog(tx, input));
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('taxguard-audit:' || $1::text, 0))`, [input.tenantId]);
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
       event_id, tenant_id, category, action, actor_uid, actor_role, client_id, case_id, target_id, details, payload_hash, prev_hash, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, GREATEST(clock_timestamp(),
       (SELECT MAX(created_at) + interval '1 microsecond' FROM taxguard_audit_log WHERE tenant_id = $2)))`,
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

/**
 * Runs `fn` once per key. The key is claimed before the work starts, so simultaneous requests cannot both run it,
 * and it is bound to the firm, the person, the operation and the request content.
 */
export async function executeIdempotent<T>(
  db: DbClient,
  idemKey: string | undefined,
  binding: { tenantId: string; actorUid: string; scope: string; request: unknown },
  fn: () => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T; replayed: boolean }> {
  const cleanKey = (idemKey || '').trim();
  if (!cleanKey) {
    const fresh = await fn();
    return { ...fresh, replayed: false };
  }
  if (cleanKey.length > 150) {
    throw Object.assign(new Error('Idempotency key is too long.'), { code: 'INVALID_REQUEST_KEY', status: 400 });
  }
  const scope = sha256Hex(JSON.stringify([binding.tenantId, binding.actorUid, binding.scope]));
  const fingerprint = sha256Hex(JSON.stringify(binding.request ?? null));
  const claimed = await db.query(
    `INSERT INTO taxguard_idempotency_keys (idem_key, scope, response_status, response_body)
     VALUES ($1, $2, 0, $3::jsonb) ON CONFLICT (idem_key, scope) DO NOTHING RETURNING idem_key`,
    [cleanKey, scope, JSON.stringify({ fingerprint })],
  );
  if (claimed.rows.length === 0) {
    const existing = await db.query<{ response_status: number; response_body: { fingerprint: string; body: T } }>(
      `SELECT response_status, response_body FROM taxguard_idempotency_keys WHERE idem_key = $1 AND scope = $2`,
      [cleanKey, scope],
    );
    const prior = existing.rows[0];
    if (prior && prior.response_body.fingerprint !== fingerprint) {
      throw Object.assign(new Error('This request key was used for a different request.'), { code: 'IDEMPOTENCY_KEY_REUSED', status: 409 });
    }
    if (!prior || prior.response_status === 0) {
      throw Object.assign(new Error('The same request is still being processed.'), { code: 'REQUEST_IN_PROGRESS', status: 409 });
    }
    return { status: prior.response_status, body: prior.response_body.body, replayed: true };
  }

  const release = () => db.query(
    `DELETE FROM taxguard_idempotency_keys WHERE idem_key = $1 AND scope = $2 AND response_status = 0`, [cleanKey, scope]);
  let result: { status: number; body: T };
  try {
    result = await fn();
  } catch (error) {
    await release();
    throw error;
  }
  if (result.status >= 200 && result.status < 300) {
    await db.query(
      `UPDATE taxguard_idempotency_keys SET response_status = $3, response_body = $4::jsonb WHERE idem_key = $1 AND scope = $2`,
      [cleanKey, scope, result.status, JSON.stringify({ fingerprint, body: result.body })],
    );
  } else {
    await release();
  }
  return { ...result, replayed: false };
}
