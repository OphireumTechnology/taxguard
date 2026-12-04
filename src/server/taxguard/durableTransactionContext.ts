import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { runPostgresTransaction, type TransactionOptions } from './postgresTransaction';

/** Must be constructed from a verified server principal, never request body fields. */
export interface AuthorizedDatabaseScope {
  readonly tenantId: string;
  readonly actorId: string;
}

export interface DurableTransaction {
  readonly scope: Readonly<AuthorizedDatabaseScope>;
  query<Row extends QueryResultRow>(sql: string, values: readonly unknown[]): Promise<QueryResult<Row>>;
}

export interface DurableTransactionRunner {
  run<T>(scope: AuthorizedDatabaseScope, work: (tx: DurableTransaction) => Promise<T>, options?: TransactionOptions): Promise<T>;
}

/** Domain repositories must still enforce resource-level authorization and tenant predicates. */
export class PostgresTransactionRunner implements DurableTransactionRunner {
  constructor(private readonly pool: Pick<Pool, 'connect'>) {}

  async run<T>(scope: AuthorizedDatabaseScope, work: (tx: DurableTransaction) => Promise<T>, options?: TransactionOptions): Promise<T> {
    if (!scope.tenantId?.trim() || !scope.actorId?.trim()) throw new Error('Authorized database scope required');
    const immutableScope = Object.freeze({ tenantId: scope.tenantId, actorId: scope.actorId });
    return runPostgresTransaction(this.pool, async (client: PoolClient) => {
      let active = true;
      const tx: DurableTransaction = {
        scope: immutableScope,
        async query<Row extends QueryResultRow>(sql: string, values: readonly unknown[]) {
          if (!active) throw new Error('Transaction context closed');
          return client.query<Row>(sql, [...values]);
        },
      };
      try { return await work(tx); }
      finally { active = false; }
    }, options);
  }
}
