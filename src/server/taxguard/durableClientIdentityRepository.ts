import type { DurableTransactionRunner } from './durableTransactionContext';

export interface OwnedClientIdentity {
  uid: string;
  clientId: string;
  role: 'client' | 'prospective_client';
}

/** Self-service lookup only; staff access requires a separate assignment-authorized repository. */
export class DurableClientIdentityRepository {
  constructor(private readonly transactions: DurableTransactionRunner) {}

  async findOwnActiveClient(tenantId: string, verifiedActorId: string): Promise<OwnedClientIdentity | null> {
    return this.transactions.run({ tenantId, actorId: verifiedActorId }, async tx => {
      const result = await tx.query<{ uid: string; client_id: string; role: OwnedClientIdentity['role'] }>(
        `SELECT i.uid, c.client_id, m.role
         FROM public.taxguard_identities i
         JOIN public.taxguard_members m ON m.tenant_id = i.tenant_id AND m.uid = i.uid
         JOIN public.taxguard_clients c ON c.tenant_id = m.tenant_id AND c.owner_uid = m.uid AND c.client_id = m.client_id
         WHERE i.tenant_id = $1 AND i.uid = $2 AND m.status = 'active'
           AND m.role IN ('client', 'prospective_client')
         LIMIT 2`,
        [tx.scope.tenantId, tx.scope.actorId],
      );
      if (result.rows.length > 1) throw new Error('Ambiguous client identity');
      const row = result.rows[0];
      return row ? { uid: row.uid, clientId: row.client_id, role: row.role } : null;
    }, { readOnly: true });
  }
}
