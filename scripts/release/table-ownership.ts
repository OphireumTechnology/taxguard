/** Evidence for decision D13: which database functions write each canonical table, and which server modules call them.
 * Reads the catalogue of a disposable local database. A function counts as a writer when its body names the table in an
 * INSERT, UPDATE, DELETE or MERGE, so writes through dynamic SQL are not seen.
 *   FUNCTION  a database function writes it
 *   SERVER    only server code writes it, with SQL or the data API
 *   READ_ONLY nothing writes it, but a function or server code reads it (policies and reference rows set at setup)
 *   UNUSED    neither a function nor server code of the canonical application names it
 * Modules of the local development application use tables of the same names in their own database and do not count. */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { startDatabase } from '../../src/tests-db/harness';

const callers = new Map<string, string[]>((JSON.parse(fs.readFileSync('docs/release/mr36/evidence/rpc-coverage.json', 'utf8')).rpcs as { name: string; callers: string[] }[]).map(r => [r.name, r.callers]));
const sources = execFileSync('git', ['ls-files', 'src/server', 'src/ai', 'server.ts'], { encoding: 'utf8' }).split('\n').filter(f => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
  .map(file => ({ file, text: fs.readFileSync(file, 'utf8') }));
const isLocal = ({ file, text }: { file: string; text: string }) => file.startsWith('src/server/db/') || /postgres(Workflow|StageEvidence|Collection|WorkforceEngine)/.test(file) || /from\s+['"][^'"]*db\/(postgres|schema)(\.js|\.ts)?['"]/.test(text);
const canonicalSources = sources.filter(s => !isLocal(s) && !/schemaManifest|workforceMatrix/.test(s.file)), localSources = sources.filter(isLocal);
const namesIn = (list: typeof sources, pattern: RegExp) => list.filter(s => pattern.test(s.text)).map(s => s.file.replace('src/server/', ''));

async function main() {
  const out = process.argv[2]; if (!out) throw new Error('usage: table-ownership.ts <output.json>');
  const database = await startDatabase();
  try {
    const tables = (await database.pool.query(`SELECT c.relname AS name,c.relrowsecurity AS rls,(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS policies,
        EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='tenant_id' AND NOT a.attisdropped) AS tenant,
        EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='tax_year' AND NOT a.attisdropped) AS "taxYear"
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') ORDER BY 1`)).rows;
    const functions = (await database.pool.query(`SELECT proname AS name,prosrc AS body FROM pg_proc WHERE pronamespace='public'::regnamespace`)).rows;
    const calls = new Map<string, Set<string>>();
    for (const f of functions) calls.set(f.name, new Set([...f.body.matchAll(/\b(?:public\.)?((?:taxguard|ai)_\w+)\s*\(/g)].map((m: RegExpMatchArray) => m[1]).filter(n => n !== f.name)));
    // A table written by a helper belongs to the modules that reach the helper.
    const reaching = (names: Set<string>) => { const all = new Set(names); for (let size = -1; size !== all.size;) { size = all.size; for (const [f, c] of calls) if ([...c].some(n => all.has(n))) all.add(f); } return all; };
    const result = tables.map(t => {
      const writes = new RegExp(`\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|MERGE\\s+INTO)\\s+(?:ONLY\\s+)?(?:public\\.)?${t.name}\\b`, 'i');
      const writers = [...new Set(functions.filter(f => writes.test(f.body)).map(f => f.name))].sort();
      const name = new RegExp(`\\b${t.name}\\b`), api = new RegExp(`from\\(\\s*['"\`]${t.name}['"\`]\\s*\\)\\s*\\.\\s*(insert|upsert|update|delete)`);
      const serverWriters = [...new Set([...namesIn(canonicalSources, writes), ...namesIn(canonicalSources, api)])].sort(), serverReaders = namesIn(canonicalSources, name);
      const readers = functions.filter(f => name.test(f.body)).map(f => f.name).sort();
      const use = writers.length ? 'FUNCTION' : serverWriters.length ? 'SERVER' : readers.length || serverReaders.length ? 'READ_ONLY' : 'UNUSED';
      return { ...t, use, localApplicationUsesSameName: namesIn(localSources, name).length > 0, writers, serverWriters, readers: use === 'READ_ONLY' ? [...readers, ...serverReaders] : undefined, modules: [...new Set([...reaching(new Set(writers))].flatMap(n => callers.get(n) ?? []))].sort() };
    });
    const count = (use: string) => result.filter(t => t.use === use).length;
    const summary = { tables: result.length, FUNCTION: count('FUNCTION'), SERVER: count('SERVER'), READ_ONLY: count('READ_ONLY'), UNUSED: count('UNUSED') };
    fs.writeFileSync(out, JSON.stringify({ summary, result }, null, 1) + '\n');
    console.log(JSON.stringify(summary));
  } finally { await database.stop(); }
}
void main();
