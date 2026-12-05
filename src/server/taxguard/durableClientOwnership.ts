import type { DurableTransaction } from './durableTransactionContext';

/** Invoke inside the same transaction as a client-owned business mutation.
 * The caller must obtain tx.scope from a verified server principal.
 * Staff operations require separate assignment and credential authorization.
 */
export async function requireActiveClientOwnership(tx: DurableTransaction, clientId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(clientId)) throw new Error('INVALID_CLIENT_ID');
  const result = await tx.query<{ client_id: string }>(
    `SELECT c.client_id FROM public.taxguard_members m
     JOIN public.taxguard_clients c ON c.tenant_id = m.tenant_id AND c.owner_uid = m.uid AND c.client_id = m.client_id
     JOIN public.taxguard_identities i ON i.uid = m.uid AND i.tenant_id = m.tenant_id
     JOIN public.taxguard_tenants t ON t.id = m.tenant_id
     WHERE m.tenant_id = $1 AND m.uid = $2 AND c.client_id = $3
       AND m.status = 'active' AND m.role = 'client' AND c.status = 'active' AND t.status = 'active'
     FOR SHARE OF m, c, i, t`,
    [tx.scope.tenantId, tx.scope.actorId, clientId],
  );
  if (result.rows.length !== 1) throw new Error('CLIENT_ACCESS_DENIED');
}
