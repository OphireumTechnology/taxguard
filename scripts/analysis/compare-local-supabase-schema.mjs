// Compares CREATE TABLE column lists of src/server/db/schema.ts with supabase/migrations + docs/proposed-migrations. Read-only. Run from the repo root.
import fs from 'node:fs';
const local = fs.readFileSync('src/server/db/schema.ts', 'utf8');
const files = [...fs.readdirSync('supabase/migrations').map(f => 'supabase/migrations/' + f), ...fs.readdirSync('docs/proposed-migrations').filter(f => /^\d{14}_.*\.sql$/.test(f)).map(f => 'docs/proposed-migrations/' + f)];
const tableRe = /CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(([\s\S]*?)\n\);/gi;
const cols = body => new Set(body.split('\n').map(l => l.trim()).filter(l => /^[a-z_][a-z0-9_]*\s+[A-Za-z]/.test(l) && !/^(PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK|EXCLUDE)\b/i.test(l)).map(l => l.split(/\s+/)[0]));
const L = new Map(); for (const m of local.matchAll(tableRe)) L.set(m[1], cols(m[2]));
const P = new Map(); const pfile = new Map();
for (const f of files) { const s = fs.readFileSync(f, 'utf8'); for (const m of s.matchAll(tableRe)) if (!P.has(m[1])) { P.set(m[1], cols(m[2])); pfile.set(m[1], f); } }
const rlsText = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
const rls = new Set([...rlsText.matchAll(/ALTER TABLE\s+(?:IF EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?([a-z_0-9]+)\s+ENABLE ROW LEVEL SECURITY/gi)].map(m => m[1]));
const both = [...L.keys()].filter(t => P.has(t));
console.log('local tables', L.size, 'supabase tables', P.size, 'same name', both.length, 'local only', L.size - both.length);
console.log('supabase tables with RLS enabled in SQL', [...P.keys()].filter(t => rls.has(t)).length, 'of', P.size);
console.log('noRLS:', [...P.keys()].filter(t => !rls.has(t)).join(' '));
console.log('\nLOCAL ONLY:', [...L.keys()].filter(t => !P.has(t)).join(' '));
console.log('\nSAME NAME, column differences (local-only | supabase-only):');
for (const t of both) { const a = L.get(t), b = P.get(t); const lo = [...a].filter(c => !b.has(c)), po = [...b].filter(c => !a.has(c)); console.log(`${t}: local-only=${lo.length} [${lo.slice(0,6).join(',')}] supabase-only=${po.length} [${po.slice(0,6).join(',')}] (${pfile.get(t).split('/').pop().slice(0,40)})`); }
