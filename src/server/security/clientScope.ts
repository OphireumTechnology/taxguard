import type { DbClient, DbTransaction } from '../db/postgres';

/** Roles that work across the whole firm. Every other staff role reaches assigned clients only. */
const FIRM_WIDE_ROLES = new Set(['practice_manager', 'operations', 'client_service', 'admin', 'super_admin']);
const ASSIGNMENT_ROLES = new Set(['practice_manager', 'admin', 'super_admin']);

export const isFirmWideRole = (role: string): boolean => FIRM_WIDE_ROLES.has(role.toLowerCase());
export const canAssignCases = (role: string): boolean => ASSIGNMENT_ROLES.has(role.toLowerCase());

/** SQL parameter that goes with `assignedClientFilter`: null means every client of the firm. */
export const scopeUid = (auth: { role: string; identityId: string }): string | null =>
  isFirmWideRole(auth.role) ? null : auth.identityId;

/**
 * Predicate limiting `clientColumn` to clients assigned to the professional in $`parameter`.
 * Both arguments are code constants, never request data. $1 must be the tenant.
 */
export function assignedClientFilter(clientColumn: string, parameter: number): string {
  const p = `$${parameter}::text`;
  return `(${p} IS NULL OR ${clientColumn} IN (
    SELECT client_id FROM taxguard_clients WHERE tenant_id = $1
      AND ${p} IN (assigned_accountant_uid, assigned_reviewer_uid, assigned_bookkeeper_uid)
    UNION SELECT client_id FROM taxguard_workflow_cases WHERE tenant_id = $1
      AND ${p} IN (preparer_uid, reviewer_uid)))`;
}

export async function isAssignedToClient(
  db: DbClient | DbTransaction,
  auth: { tenantId: string; role: string; identityId: string },
  clientId: string,
): Promise<boolean> {
  if (isFirmWideRole(auth.role)) return true;
  const found = await db.query(
    `SELECT client_id FROM taxguard_clients c WHERE c.tenant_id = $1 AND c.client_id = $2 AND ${assignedClientFilter('c.client_id', 3)}`,
    [auth.tenantId, clientId, auth.identityId],
  );
  return found.rows.length > 0;
}
