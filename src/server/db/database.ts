export interface TaxGuardDatabase {
  driver: string;
  durable: boolean;
  collections: {
    questionnaires: Map<string, Record<string, unknown>>;
    documents: Map<string, Record<string, unknown>>;
    requests: Map<string, Record<string, unknown>>;
    appointments: Map<string, Record<string, unknown>>;
    threads: Map<string, Record<string, unknown>>;
    invoices: Map<string, Record<string, unknown>>;
    cases: Map<string, Record<string, unknown>>;
    staffMembers: Map<string, Record<string, unknown>>;
    invitations: Map<string, Record<string, unknown>>;
    recoveryRequests: Map<string, Record<string, unknown>>;
    jobs: Map<string, Record<string, unknown>>;
  };
  close(): Promise<void>;
}

export async function createTaxGuardDatabase(): Promise<TaxGuardDatabase> {
  // In-memory store — ephemeral per AI Studio Web container guidelines
  return {
    driver: 'in-memory',
    durable: false,
    collections: {
      questionnaires: new Map(),
      documents: new Map(),
      requests: new Map(),
      appointments: new Map(),
      threads: new Map(),
      invoices: new Map(),
      cases: new Map(),
      staffMembers: new Map(),
      invitations: new Map(),
      recoveryRequests: new Map(),
      jobs: new Map(),
    },
    async close() {
      // No external sockets to tear down
    },
  };
}
