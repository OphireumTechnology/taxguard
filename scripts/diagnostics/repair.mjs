/**
 * npm run diagnostics:repair -- --list
 * npm run diagnostics:repair -- --apply ID --approved-by NAME --reason TEXT --out FILE
 *
 * See repair-engine.mjs. It commits and pushes nothing: a person reviews the difference. The record in FILE is the reference
 * for the step "Repaired" of the finding. Exit code: 0 repaired or nothing to do, 1 taken back, 2 refused or wrong use.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPAIRS, runRepair } from './repair-engine.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? '' : process.argv[i + 1] ?? ''; };
if (process.argv.includes('--list')) { for (const r of REPAIRS) console.log(`${r.id}  (${r.checkId})  ${r.title}`); process.exit(0); }
const repair = REPAIRS.find(r => r.id === arg('apply')), out = arg('out'), root = process.cwd();
const inside = out && path.relative(root, path.resolve(out));
if (!repair || !out || (!inside.startsWith('..') && !path.isAbsolute(inside))) { console.error('Use --list, or --apply ID --approved-by NAME --reason TEXT --out FILE (outside the repository).'); process.exit(2); }
const record = runRepair({ root, repair, approvedBy: arg('approved-by'), reason: arg('reason') });
fs.writeFileSync(out, JSON.stringify(record, null, 1) + '\n');
console.log(JSON.stringify({ status: record.status, code: record.code, files: record.files.length }));
process.exit(record.status === 'REFUSED' ? 2 : ['REPAIRED', 'NOTHING_TO_REPAIR'].includes(record.status) ? 0 : 1);
