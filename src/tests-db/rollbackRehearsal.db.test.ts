import fs from 'node:fs';
import path from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apply, pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { generatedRollback, isGenerated, recordSteps, rollbackPath } from '../../scripts/staging/build-rollbacks';
import { rollbackDifferences, takeSnapshot } from '../../scripts/staging/rollback-builder';

// Every proposal, and the core migration that runs between them, is undone in reverse order on a disposable
// database, applied again, and undone once more with exactly the files an operator would run.
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const withoutTransaction = (sql: string) => sql.replace(/^(BEGIN|COMMIT);$/gm, '');
/** Hand-written rollbacks keep history on purpose, so they do not return the exact earlier schema. */
const KEEPS_HISTORY: Record<string, RegExp> = {
  // Grants of the server role stay, so that sign-in cannot lose access to its tables.
  '20261204120000_taxguard_service_role_identity_grants.sql': /^((ai|taxguard)_\w+|schema public): server privileges$/,
  // The diagnostic rows stay for later investigation.
  '20261205120000_taxguard_registration_lifecycle_diagnostics.sql': /: (taxguard_registration_attempts|idx_taxguard_reg_attempts_)\S* still there$/,
  // The retention date of those rows stays.
  '20261205180000_taxguard_registration_attempts_authority_hardening.sql': /^columns: taxguard_registration_attempts\.retention_until still there$/,
};

describe('migration rollbacks', () => {
  let database: TestDatabase;
  const recorder = recordSteps();
  const steps = recorder.steps;
  const run = async (sql: string, label: string) => {
    const client = await database.pool.connect();
    try { await client.query(sql); } catch (error: any) { await client.query('ROLLBACK'); throw new Error(`${label}: ${error.message}`); } finally { client.release(); }
  };
  beforeAll(async () => { database = await startDatabase({ onEntry: recorder.onEntry }); });
  afterAll(async () => { await database?.stop(); });

  it('has a current rollback script for every step', () => {
    expect(steps.length).toBeGreaterThanOrEqual(117);
    const missing = steps.filter(s => !fs.existsSync(rollbackPath(s.file))).map(s => s.file);
    expect(missing).toEqual([]);
    const stale = steps.filter(s => { const sql = read(rollbackPath(s.file)); return isGenerated(sql) && sql !== generatedRollback(s); }).map(s => s.file);
    expect(stale, 'run: npx tsx scripts/staging/build-rollbacks.ts').toEqual([]);
  });

  it('refuses to delete real rows and then changes nothing', async () => {
    const step = steps.find(s => s.file.includes('taxguard_ai_agent_evaluation'))!;
    const guarded = steps.filter(s => { const sql = read(rollbackPath(s.file)); return isGenerated(sql) && sql.includes('ROLLBACK_REFUSED_DATA_PRESENT'); });
    expect(guarded.length).toBeGreaterThan(30);
    const client: pg.PoolClient = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE public.ai_evaluation_dimensions DROP CONSTRAINT ai_evaluation_dimensions_dimension_check');
      await client.query(`INSERT INTO public.ai_evaluation_dimensions(dimension,description) SELECT dimension||'_synthetic',description FROM public.ai_evaluation_dimensions LIMIT 1`);
      await expect(client.query(withoutTransaction(read(rollbackPath(step.file))))).rejects.toThrow('ROLLBACK_REFUSED_DATA_PRESENT');
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect(rollbackDifferences(steps.at(-1)!.after, await takeSnapshot(database.pool))).toEqual([]);
  });

  it('returns to the exact earlier schema at every step', async () => {
    const problems: Record<string, string[]> = {};
    for (const step of [...steps].reverse()) {
      const name = path.basename(step.file), sql = read(rollbackPath(step.file));
      if (!isGenerated(sql)) {
        const client = await database.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(withoutTransaction(sql));
          const left = rollbackDifferences(step.before, await takeSnapshot(client));
          const allowed = KEEPS_HISTORY[name];
          if (allowed ? !left.length || left.some(d => !allowed.test(d)) : left.length) problems[`${name} (hand-written)`] = left;
        } catch (error: any) { problems[`${name} (hand-written)`] = [error.message];
        } finally { await client.query('ROLLBACK'); client.release(); }
      }
      await run(isGenerated(sql) ? sql : generatedRollback(step), name);
      const left = rollbackDifferences(step.before, await takeSnapshot(database.pool));
      if (left.length) problems[name] = left;
    }
    expect(problems).toEqual({});
  }, 240_000);

  it('can apply every step again and end at the same schema', async () => {
    for (const step of steps) await apply(database.pool, path.dirname(step.file), path.basename(step.file));
    expect(rollbackDifferences(steps.at(-1)!.after, await takeSnapshot(database.pool))).toEqual([]);
  }, 120_000);

  it('still keeps two practices apart after everything was undone and applied again', async () => {
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('again-a', 'Synthetic A'), ('again-b', 'Synthetic B');
        INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('again-a', 'ca', 'own-a', 'Synthetic client A'), ('again-b', 'cb', 'own-b', 'Synthetic client B');
        INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('again-a', 'mgr-a', 'practice_manager', 'active'), ('again-b', 'mgr-b', 'practice_manager', 'active')`);
      const practice = new PracticeStore(pgRpc(client as unknown as pg.Client));
      const seen = JSON.stringify(await practice.listClients('again-a', 'mgr-a'));
      expect(seen).toContain('Synthetic client A'); expect(seen).not.toContain('Synthetic client B');
      for (const [tenant, uid] of [['again-b', 'mgr-a'], ['again-a', 'mgr-b']]) {
        await client.query('SAVEPOINT s'); await expect(practice.listClients(tenant, uid)).rejects.toThrow(); await client.query('ROLLBACK TO s');
      }
      const open = (await client.query(`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE nspname = 'public' AND relkind = 'r' AND relname LIKE 'taxguard%' AND NOT relrowsecurity`)).rows;
      expect(open).toEqual([]);
    } finally { await client.query('ROLLBACK'); client.release(); }
  });

  it('runs the operator files in reverse order without an error', async () => {
    for (const step of [...steps].reverse()) await run(read(rollbackPath(step.file)), path.basename(step.file));
  }, 120_000);
});
