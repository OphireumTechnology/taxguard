import { restoreCatalog } from './restore-comparison';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { assertRecoveryInvocation } from './recovery-invocation-guard';
import { discoverBackupTools, backupToolMajor } from './backup-tools.mjs';
import { schemaFingerprint } from './schema-fingerprint';

// This rehearsal creates its own disposable loopback server. There is no target URL option,
// no .env loading and no ability to operate on a Supabase database. Password is passed in the
// child environment, never arguments/output. Real staging backup remains an owner operation.
assertRecoveryInvocation(process.argv, process.env);
for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) {
  if (fs.existsSync(file)) throw new Error('BACKUP_REHEARSAL_ENV_FILE_REFUSED');
}
const { apply, PROPOSALS, startDatabase } = await import('../../src/tests-db/harness');
const { exerciseRestored, loadRecoveryDataset } = await import('./recovery-dataset');
const { dump, restore } = discoverBackupTools();
if (!dump || !restore || !path.isAbsolute(dump) || !path.isAbsolute(restore) || !fs.existsSync(dump) || !fs.existsSync(restore)) {
  console.error('BACKUP_TOOLS_REQUIRED: set absolute paths for TAXGUARD_PG_DUMP_BIN and TAXGUARD_PG_RESTORE_BIN (PostgreSQL 17+).');
  process.exit(2);
}
const db = await startDatabase();
const startedAt = Date.now();
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'taxguard-backup-rehearsal-'));
const archive = path.join(directory, 'synthetic.dump');
const config = db.pool.options;
const child = (executable: string, args: string[]) => new Promise<void>((resolve, reject) => {
  execFile(executable, args, { windowsHide: true, timeout: 120_000, env: { ...process.env, PGPASSWORD: String(config.password) } }, error => {
    if (error) reject(new Error(`BACKUP_TOOL_FAILED: ${path.basename(executable)} exit=${error.code ?? 'unknown'}`)); else resolve();
  });
});
const version = (executable: string) => new Promise<number|null>((resolve,reject) => {
  execFile(executable,['--version'],{windowsHide:true,timeout:10000},(error,stdout)=>error?reject(new Error('BACKUP_TOOL_VERSION_FAILED')):resolve(backupToolMajor(stdout)));
});
// The physical copy needs the server programs of the same PostgreSQL 17 download; without them only the dump is rehearsed.
const beside = (name: string) => { const file = path.join(path.dirname(dump), name + path.extname(dump)); return fs.existsSync(file) ? file : undefined; };
const [baseBackup, verifyBackup, pgCtl] = ['pg_basebackup', 'pg_verifybackup', 'pg_ctl'].map(beside);
const copyDirectory = path.join(directory, 'physical');
// The started server would keep pipes open, so pg_ctl gets none; the server writes to a file inside the disposable folder.
const control = (args: string[]) => new Promise<void>((resolve, reject) => {
  const process = spawn(pgCtl!, ['-D', copyDirectory, '-w', '-t', '60', ...args], { windowsHide: true, stdio: 'ignore' });
  process.once('error', reject); process.once('exit', code => code === 0 ? resolve() : reject(new Error(`BACKUP_TOOL_FAILED: pg_ctl exit=${code}`)));
});
const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = net.createServer(); probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as net.AddressInfo; probe.close(() => resolve(port)); });
});
let restored: pg.Pool | undefined, copy: pg.Pool | undefined, copyRunning = false;
try {
  if (await version(dump)!==17 || await version(restore)!==17) throw new Error('BACKUP_TOOL_VERSION_INCOMPATIBLE');
  await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES('backupSynthetic','Synthetic backup practice')");
  await db.pool.query("SELECT taxguard_security_record('backupSynthetic',NULL,gen_random_uuid(),'AUTH_FAILURE','warning')");
  const dataset = await loadRecoveryDataset(db.pool);
  const snapshot = async (client: pg.Pool | pg.Client) => {
    const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
    const tablesSnapshot: Record<string, unknown> = {};
    for (const { tablename } of tables) {
      if (!/^[a-z0-9_]+$/.test(tablename)) throw new Error('BACKUP_TABLE_INVALID');
      const data = (await client.query(`SELECT COALESCE(jsonb_agg(row_data ORDER BY row_data::text),'[]'::jsonb)::text data
        FROM (SELECT to_jsonb(t) row_data FROM public.${tablename} t) q`)).rows[0].data;
      const policy = (await client.query('SELECT relrowsecurity, relforcerowsecurity, COALESCE(relacl, acldefault(\'r\', relowner))::text FROM pg_class WHERE oid=$1::regclass', [`public.${tablename}`])).rows[0];
      tablesSnapshot[tablename] = { sha256: createHash('sha256').update(data).digest('hex'), policy };
    }
    const functions = (await client.query("SELECT oid::regprocedure::text sig, pg_get_functiondef(oid) definition, proacl::text FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY sig")).rows;
    const defaults = await client.query(`SELECT relname, ARRAY(
      SELECT unnest(acldefault(CASE WHEN relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, relowner))::text ORDER BY 1
      ) acl FROM pg_class WHERE relnamespace = 'public'::regnamespace`);
    const fingerprint = await schemaFingerprint(client);
    const schema = restoreCatalog(fingerprint.groups, new Map(defaults.rows.map(r => [r.relname, r.acl])));
    return { raw: fingerprint.sha256, comparable: JSON.stringify({ tablesSnapshot, functions, schema }) };
  };
  const before = await snapshot(db.pool);
  const connection = ['--host=127.0.0.1', `--port=${config.port}`, '--username=postgres'];
  const dumpStarted = Date.now();
  await child(dump, [...connection, '--format=custom', '--no-owner', `--file=${archive}`, '--dbname=taxguard_test']);
  const dumpMs = Date.now() - dumpStarted, archiveBytes = fs.statSync(archive).size;
  await db.pool.query('CREATE DATABASE taxguard_restore');
  const restoreStarted = Date.now();
  await child(restore, [...connection, '--exit-on-error', '--no-owner', '--dbname=taxguard_restore', archive]);
  const restoreMs = Date.now() - restoreStarted;
  restored = new pg.Pool({ max: 4, host: '127.0.0.1', port: config.port, user: 'postgres', password: String(config.password), database: 'taxguard_restore' });
  const after = await snapshot(restored);
  if (after.comparable !== before.comparable) throw new Error('BACKUP_RESTORE_INTEGRITY_FAILED');
  const row = (await restored.query("SELECT metadata FROM taxguard_audit_log WHERE tenant_id='backupSynthetic'")).rows[0];
  if (row.metadata.category !== 'SECURITY') throw new Error('BACKUP_AUDIT_MISSING');
  try { await restored.query("DELETE FROM taxguard_audit_log WHERE tenant_id='backupSynthetic'"); throw new Error('BACKUP_IMMUTABILITY_FAILED'); }
  catch (error: any) { if (error.message !== 'SECURITY_EVENT_IMMUTABLE') throw error; }
  // The restored copy accepts the newest migration again and still equals the original, then carries on working.
  const latest = PROPOSALS.at(-1)!;
  await apply(restored, 'docs/proposed-migrations', latest);
  if ((await snapshot(restored)).comparable !== before.comparable) throw new Error('BACKUP_MIGRATION_NOT_REPEATABLE');
  await exerciseRestored(restored, dataset);
  const rows = Number((await db.pool.query(`SELECT sum((xpath('/row/n/text()', query_to_xml(format('SELECT count(*) n FROM public.%I', tablename), false, true, '')))[1]::text::bigint) AS n FROM pg_tables WHERE schemaname = 'public'`)).rows[0].n);
  const tables = Number((await db.pool.query("SELECT count(*) n FROM pg_tables WHERE schemaname='public'")).rows[0].n);
  // Physical copy: every file of the server while it runs, checked against its manifest, started on its own port and compared.
  let physical: Record<string, unknown> = { status: 'NOT_RUN', reason: 'SERVER_PROGRAMS_MISSING' };
  if (baseBackup && verifyBackup && pgCtl) {
    if (await version(baseBackup) !== 17) throw new Error('BACKUP_TOOL_VERSION_INCOMPATIBLE');
    const now = await snapshot(db.pool), copyStarted = Date.now();
    await child(baseBackup, [...connection, `--pgdata=${copyDirectory}`, '--wal-method=stream', '--checkpoint=fast', '--no-password']);
    const copyMs = Date.now() - copyStarted;
    await child(verifyBackup, [copyDirectory]);
    // Work after the copy was taken must not appear in it.
    await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES('afterCopy','Synthetic later practice')");
    const port = await freePort(), startStarted = Date.now();
    copyRunning = true; // also when starting fails half-way, the end of this script tries to stop it
    await control(['-l', path.join(directory, 'physical.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`, 'start']);
    const startMs = Date.now() - startStarted;
    copy = new pg.Pool({ max: 4, host: '127.0.0.1', port, user: 'postgres', password: String(config.password), database: 'taxguard_test' });
    const copied = await snapshot(copy);
    if (copied.raw !== now.raw || copied.comparable !== now.comparable) throw new Error('BACKUP_PHYSICAL_INTEGRITY_FAILED');
    await exerciseRestored(copy, dataset);
    physical = { status: 'PASS', copyMs, startMs, manifestVerified: true, identical: true, laterWorkAbsent: true, copyWorks: true };
  }
  console.log(JSON.stringify({ status: 'PASS', tables, rows, archiveBytes, dumpMs, restoreMs, migrationRepeated: latest, restoredCopyWorks: true, physical, rawFingerprintEqual: before.raw === after.raw, comparison: 'postgres17-effective-acl-and-literal-casts', syntheticOnly: true, destination: 'disposable-loopback', archiveRetained: false, durationMs:Date.now()-startedAt }));
} finally {
  try { await restored?.end(); await copy?.end(); if (copyRunning) await control(['-m', 'fast', 'stop']).catch(() => undefined); }
  finally {
    try { await db.stop(); }
    finally {
      const resolved = path.resolve(directory);
      if (resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('taxguard-backup-rehearsal-')) fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
}
