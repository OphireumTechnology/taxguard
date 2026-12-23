/**
 * The database functions the production server calls: every taxguard_* name quoted in tracked server source that a
 * tracked migration defines. Always read from the current files, so a new function cannot be missing from a report.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const tracked = (...patterns) => execFileSync('git', ['ls-files', ...patterns], { encoding: 'utf8' }).split('\n').filter(Boolean);
/** @returns {Map<string, string[]>} function name -> server files that name it, both sorted. */
export function productionFunctionCallers() {
  const defined = new Set(), callers = new Map();
  for (const file of tracked('supabase/migrations/*.sql', 'docs/proposed-migrations/*.sql'))
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi)) defined.add(m[1].toLowerCase());
  for (const file of tracked('server.ts', 'src/server/*.ts', 'src/server/**/*.ts'))
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/['"`](taxguard_[a-z_0-9]+)['"`]/g))
      if (defined.has(m[1])) callers.set(m[1], new Set([...(callers.get(m[1]) ?? []), file]));
  return new Map([...callers].sort(([a], [b]) => a.localeCompare(b)).map(([name, from]) => [name, [...from].sort()]));
}
