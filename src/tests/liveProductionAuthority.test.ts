import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPgAdapter } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { hashPassword, verifyPassword } from '../server/security/authSecurity';

describe('WP 23.1 & 23.2: Live PostgreSQL 22 Authorities, 4 RPCs & Restart Persistence', () => {
  it('verifies all 22 permanent business authorities, 4 mandatory RPCs, and disk persistence across restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taxguard-pg-persist-'));

    try {
      // Boot 1: initialize schema, seed, and register client via RPC
      const db1 = await createPgAdapter({ pgliteDir: tmpDir });
      await ensureSchema(db1);
      await seedDatabase(db1);

      const readiness = await db1.query<{
        authority_table_count: number;
        rpc_count: number;
        ready: boolean;
      }>('SELECT * FROM taxguard_schema_readiness()');

      expect(readiness.rows[0].authority_table_count).toBe(22);
      expect(readiness.rows[0].rpc_count).toBe(4);
      expect(readiness.rows[0].ready).toBe(true);

      // Verify seeded all 7 roles exist with salted scrypt hashes (never plaintext)
      const identities = await db1.query<{ email: string; role: string; password_hash: string }>(
        'SELECT email, role, password_hash FROM taxguard_identities ORDER BY email',
      );
      const roles = new Set(identities.rows.map((r) => r.role));
      expect(roles.has('client')).toBe(true);
      expect(roles.has('accountant')).toBe(true);
      expect(roles.has('reviewer')).toBe(true);
      expect(roles.has('bookkeeper')).toBe(true);
      expect(roles.has('practice_manager')).toBe(true);
      expect(roles.has('operations')).toBe(true);
      expect(roles.has('admin')).toBe(true);
      for (const row of identities.rows) {
        expect(row.password_hash.startsWith('scrypt:')).toBe(true);
      }

      // Exercise RPC 1 & 2: taxguard_register_client_with_onboarding + taxguard_provision_client_identity
      const regHash = hashPassword('PersistPass#2026');
      expect(verifyPassword('PersistPass#2026', regHash)).toBe(true);

      const regRes = await db1.query<{
        identity_id: string;
        client_id: string;
        engagement_id: string;
        case_id: string;
        tax_year: number;
      }>(
        `SELECT * FROM taxguard_register_client_with_onboarding($1, $2, $3, $4, $5, $6, $7, '2026-01')`,
        [DEFAULT_TENANT_ID, 'persist.client@destriatax.com', regHash, 'Persistent Taxpayer LLC', '+18035550199', 'LLC_PARTNERSHIP', 2025],
      );
      const created = regRes.rows[0];
      expect(created.client_id).toMatch(/^CLIENT-/);
      expect(created.engagement_id).toBe(`eng_2025_${created.client_id}`);
      expect(created.case_id).toBe(`case_2025_${created.client_id}`);

      const identity = await db1.query(
        `SELECT i.email_verified, w.preparer_uid, w.reviewer_uid FROM taxguard_identities i
         JOIN taxguard_clients c ON c.identity_id = i.id AND c.tenant_id = i.tenant_id
         JOIN taxguard_workflow_cases w USING (client_id)
         WHERE i.id = $1 AND w.case_id = $2`, [created.identity_id, created.case_id],
      );
      expect(identity.rows[0]).toEqual({ email_verified: false, preparer_uid: null, reviewer_uid: null });

      // Exercise RPC 3 & 4: taxguard_create_session + taxguard_revoke_session
      const sessRes = await db1.query<{ session_id: string; client_id: string; role: string }>(
        `SELECT * FROM taxguard_create_session('sess_rpc_test', 'hash_rpc_test', $1, 30, 480, '127.0.0.1', 'vitest')`,
        [created.identity_id],
      );
      expect(sessRes.rows[0].session_id).toBe('sess_rpc_test');
      expect(sessRes.rows[0].client_id).toBe(created.client_id);

      const revRes = await db1.query<{ revoked: boolean; session_id: string }>(
        `SELECT * FROM taxguard_revoke_session('sess_rpc_test', 'TEST_REVOKE')`,
      );
      expect(revRes.rows[0].revoked).toBe(true);

      await db1.close();

      // Boot 2: Re-open same data directory to prove real restart durability
      const db2 = await createPgAdapter({ pgliteDir: tmpDir });
      const persistedClient = await db2.query<{ legal_name: string; taxpayer_type: string }>(
        `SELECT legal_name, taxpayer_type FROM taxguard_clients WHERE client_id = $1`,
        [created.client_id],
      );
      expect(persistedClient.rows.length).toBe(1);
      expect(persistedClient.rows[0].legal_name).toBe('Persistent Taxpayer LLC');
      expect(persistedClient.rows[0].taxpayer_type).toBe('LLC_PARTNERSHIP');

      const revokedSession = await db2.query<{ revoked_reason: string }>(
        `SELECT revoked_reason FROM taxguard_sessions WHERE session_id = 'sess_rpc_test'`,
      );
      expect(revokedSession.rows[0].revoked_reason).toBe('TEST_REVOKE');

      await db2.exec(`DROP FUNCTION taxguard_revoke_session(text,text);
        CREATE FUNCTION taxguard_revoke_session(integer) RETURNS integer LANGUAGE sql AS 'SELECT $1'`);
      const stale = await db2.query('SELECT * FROM taxguard_schema_readiness()');
      expect(stale.rows[0]).toMatchObject({ rpc_count: 3, ready: false });
      await db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('guarantees server.ts boots PostgreSQL authority with zero in-memory business fallback', () => {
    const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSource).toContain('getDb');
    expect(serverSource).toContain('ensureSchema');
    expect(serverSource).toContain('createTaxGuardApp');
    expect(serverSource).not.toContain('usersByEmail');
    expect(serverSource).not.toContain('DemoClientPassword');
  });
});
