/**
 * npm run diagnostics:collect -- --record DIR/manifest.json --gaps FILE.csv [--hosted FILE.json --pr NUMBER] --out FILE
 *
 * Makes the evidence file for the diagnostics of one commit from the record of `npm run verify`, the gap list and the
 * results of the checks at GitHub. It reads files only: it runs no test, connects to nothing and estimates nothing. What the
 * files do not show for exactly this commit is NOT_MEASURED. The server reads the file from TAXGUARD_DIAGNOSTIC_EVIDENCE_FILE.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repositoryResults, sealBundle, verifyBundle, type GapEntry, type HostedChecks, type VerificationRecord } from '../../src/server/diagnostics/evidence';

/** Reads CSV with quoted fields, also when a field holds a comma, a quote or a line break. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [[]]; let field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1)!.push(field.replace(/\r$/, '')); field = ''; if (c === '\n') rows.push([]); }
    else field += c;
  }
  if (quoted) throw new Error('CSV_INVALID');
  if (field || rows.at(-1)!.length) rows.at(-1)!.push(field);
  return rows.filter(r => r.length > 1 || r[0]);
}
export function gapsFrom(text: string): GapEntry[] {
  const [head, ...rows] = csvRows(text.replace(/^\uFEFF/, '')), at = ['id', 'severity', 'title', 'status'].map(n => head.indexOf(n));
  if (at.includes(-1) || rows.some(r => r.length !== head.length)) throw new Error('GAP_LIST_INVALID');
  return rows.map(r => ({ id: r[at[0]], severity: r[at[1]], title: r[at[2]], status: r[at[3]] }));
}
export function hostedFrom(value: any, pr: string): HostedChecks | null {
  const entry = value?.[pr];
  return entry && typeof entry.commit === 'string' && entry.checks ? { commit: entry.commit, checks: Object.entries(entry.checks).map(([name, status]) => ({ name, status: String(status) })) } : null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (name: string) => { const i = process.argv.indexOf('--' + name); return i < 0 ? '' : process.argv[i + 1] ?? ''; };
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  const out = arg('out'), json = (file: string) => file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (!out || !arg('record')) { console.error('Use: npm run diagnostics:collect -- --record FILE --gaps FILE [--hosted FILE --pr NUMBER] --out FILE'); process.exit(2); }
  const inside = path.relative(git('rev-parse', '--show-toplevel'), path.resolve(out));
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) { console.error('The evidence file must be outside the repository.'); process.exit(2); }
  const commit = git('rev-parse', 'HEAD');
  const bundle = sealBundle({ commit, clean: git('status', '--porcelain') === '', collectedAt: new Date().toISOString(), results: repositoryResults({ commit, record: json(arg('record')) as VerificationRecord,
    hosted: hostedFrom(json(arg('hosted')), arg('pr')), gaps: arg('gaps') ? gapsFrom(fs.readFileSync(arg('gaps'), 'utf8')) : null }) });
  fs.writeFileSync(out, JSON.stringify(bundle, null, 1) + '\n');
  const count = (o: string) => bundle.results.filter(r => r.outcome === o).length, usable = verifyBundle(bundle);
  console.log(JSON.stringify({ commit, passed: count('PASS'), findings: count('FINDING'), notMeasured: count('NOT_MEASURED'), usable: usable.ok, ...(usable.ok === false ? { reason: usable.reason } : {}), sha256: bundle.sha256 }));
}
