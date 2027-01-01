/**
 * node scripts/e2e/repeat-journey.mjs TIMES REPORT.json FILE "PART OF THE TEST NAME" ["PREPARING TESTS, a regular expression"]
 *
 * Runs one browser journey several times, each time on a new server with a new database, because most journeys change
 * the case they work on. No retries: one failed round makes the command fail. A round counts only when exactly the
 * expected tests ran, so a renamed or skipped test cannot pass unnoticed.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const [times, report, file, name, before = ''] = process.argv.slice(2);
if (!(Number(times) > 0) || !report || !file || !name) { console.error('Usage: repeat-journey.mjs TIMES REPORT.json FILE NAME [BEFORE]'); process.exit(2); }
const rounds = []; let expected = 0;
for (let round = 1; round <= Number(times); round++) {
  const startedAt = new Date(), pattern = before ? `${before}|${name}` : name;
  const r = spawnSync(`npm run test:e2e -- ${file} -t "${pattern}"`, { shell: true, encoding: 'utf8', maxBuffer: 2 ** 26, env: { ...process.env, E2E_PROFILES: process.env.E2E_PROFILES || 'default', E2E_BUILT_SITE: '1' } });
  const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, ''), counts = text.match(/^\s*Tests\s+(.*)$/m)?.[1] ?? '';
  const passed = Number(counts.match(/(\d+) passed/)?.[1] ?? 0), failed = Number(counts.match(/(\d+) failed/)?.[1] ?? 0);
  expected ||= passed;
  const ok = r.status === 0 && passed > 0 && passed === expected && !failed;
  rounds.push({ round, ok, passed, failed, exitCode: r.status, startedAt: startedAt.toISOString(), seconds: Math.round((Date.now() - startedAt) / 1000) });
  console.log(JSON.stringify(rounds.at(-1))); if (!ok) console.log(text.slice(-6000));
  fs.writeFileSync(report, JSON.stringify({ file, name, before, retries: 0, rounds }, null, 1) + '\n');
}
process.exit(rounds.every(x => x.ok) ? 0 : 1);
