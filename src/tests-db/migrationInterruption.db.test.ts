import fs from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildMigrationManifest } from '../../scripts/staging/migration-manifest.mjs';
import { rollbackDifferences, takeSnapshot, type Snapshot } from '../../scripts/staging/rollback-builder';
import { startDatabase, type TestDatabase } from './harness';

// Every migration is interrupted twice before it is applied for real, on a database that has all earlier ones:
//  1. everything has run, but the connection is lost before the end: the database must be exactly as before.
//  2. someone ran only the first half, command by command, without one transaction, and then the whole file. That must
//     either end at the right schema or stop with an error; a wrong schema without an error is never allowed.
const entries: Array<{ file: string; kind: string }> = buildMigrationManifest().entries;
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi, '').replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gm, '');

/** The commands of a file. Quoted text, function bodies and comments may contain semicolons. */
export function commands(sql: string): string[] {
  const parts: string[] = []; let from = 0;
  const token = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"[^"]*"|\$(\w*)\$[\s\S]*?\$\1\$|;/g;
  for (let m = token.exec(sql); m; m = token.exec(sql)) if (m[0] === ';') { parts.push(sql.slice(from, token.lastIndex)); from = token.lastIndex; }
  parts.push(sql.slice(from));
  return parts.filter(p => p.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim());
}

describe('interrupted migrations', () => {
  let database: TestDatabase, at = -1, before: Snapshot, half: { snapshot?: Snapshot; error?: string };
  const lost: Record<string, string[]> = {}, wrong: Record<string, string[]> = {}, stopped: string[] = [], repeated: string[] = [], notApplied: string[] = [];
  async function interrupt(pool: pg.Pool, file: string) {
    const sql = read(file), client = await pool.connect(); let ended = '';
    client.on('error', () => undefined);
    // One text with several commands is one transaction; the last one ends the connection before it is complete. The mark
    // before it is a sequence, which keeps its number without a commit: the database itself proves that everything had run.
    // The program sees the end as 57P01 or, when Windows drops the connection before that message is read, as ECONNRESET.
    try { await client.query(`${sql}\n;SELECT nextval('interruption_probe.ran');SELECT pg_terminate_backend(pg_backend_pid());`); } catch (error: any) { ended = error.code ?? error.message; }
    client.release(true);
    const ran = Number((await pool.query('SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS n FROM interruption_probe.ran')).rows[0].n);
    if (ran !== at + 1 || !['57P01', 'ECONNRESET'].includes(ended)) notApplied.push(`${file}: ${ended || 'not interrupted'}, mark ${ran} of ${at + 1}`);
    const left = rollbackDifferences(before, await takeSnapshot(pool));
    if (left.length) lost[file] = left;
    const list = commands(sql), again = await pool.connect(); half = {};
    try {
      await again.query('BEGIN');
      for (const command of list.slice(0, Math.ceil(list.length / 2))) await again.query(command);
      await again.query(sql);
      half.snapshot = await takeSnapshot(again);
    } catch (error: any) { half.error = `${error.code}: ${error.message}`; } finally { await again.query('ROLLBACK'); again.release(); }
  }
  beforeAll(async () => {
    database = await startDatabase({ onEntry: async (pool, entry) => {
      if (!entry) await pool.query('CREATE SCHEMA interruption_probe; CREATE SEQUENCE interruption_probe.ran');
      const now = await takeSnapshot(pool);
      if (entry) {
        if (half.error) stopped.push(entry.file);
        else { const d = rollbackDifferences(now, half.snapshot!); if (d.length) wrong[entry.file] = d; else repeated.push(entry.file); }
      }
      before = now; at++;
      if (at < entries.length) await interrupt(pool, entries[at].file);
    } });
  }, 600_000);
  afterAll(async () => { await database?.stop(); });

  it('interrupts every migration', () => { expect(at).toBe(entries.length); expect(notApplied).toEqual([]); });
  it('leaves nothing behind when the connection is lost', () => { expect(lost).toEqual({}); });
  it('never ends at a wrong schema after half a migration and a second attempt', () => {
    expect(wrong).toEqual({});
    // These need one transaction: applied command by command and interrupted, the second attempt stops with an error.
    expect(repeated.length + stopped.length).toBe(entries.length);
    if (process.env.MIGRATION_INTERRUPTION_REPORT) fs.writeFileSync(process.env.MIGRATION_INTERRUPTION_REPORT, JSON.stringify({ total: entries.length, repeated, stopped }, null, 2));
  });
  it('splits commands without cutting a function body, text or comment', () => {
    expect(commands("SELECT ';'; -- a;b\nDO $x$ BEGIN PERFORM 1; END $x$; /* ; */ SELECT 1")).toHaveLength(3);
  });
});
