/**
 * Classifies the authorization replays written by the database tests (src/tests-db/authorizationReplay.ts).
 *   npm run test:db:authorization -- <dir>          (runs the suites with the replay on)
 *   node scripts/release/authorization-report.mjs <dir> [output.json]
 *
 * Only replays of requests that then succeeded for the real person count. Fails when an outsider's request wrote
 * something or received a client's data and the function is not listed below with its reason.
 */
import fs from 'node:fs';
import path from 'node:path';
import { productionFunctionCallers } from './production-functions.mjs';

const [dir, output] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir)) { console.error('Usage: authorization-report.mjs <dir> [output.json]'); process.exit(2); }

const STAFF = ['unassigned accountant', 'unassigned reviewer', 'operations staff'];
const SHARED = 'Shared tax content of the practice: rules, templates and sources hold no client data. Any accountant or reviewer of the practice may work on it; a second reviewer approves.';
const NEW_PERSON = 'Creates the records of a person who has none. The server passes the identity Supabase verified.';
/** Outsiders who may be answered, or may write, and why. Anyone else is a failure. */
const BY_DESIGN = [
  { match: /^taxguard_tax_(form_rule|return_template|rule_set|rule_test|rule_coverage|source)_/, people: STAFF, reason: SHARED },
  { match: /^taxguard_(provision_client_identity|register_client_with_onboarding)$/, people: ['unknown person'], reason: NEW_PERSON },
  { match: /^taxguard_accept_staff_invitation$/, people: ['unknown person'], reason: 'An invited person has no account yet. The one-time token and the verified email decide, and the membership still waits for approval.' },
  { match: /^taxguard_create_session$/, people: ['unrelated client', ...STAFF], reason: 'The person named is the one who signs in: the server passes the id Supabase verified, and another active person of the practice only gets a session of their own. A person of another practice, a disabled or an unknown one is refused.' },
  { match: /^taxguard_(case_status_report|dash_my_work)$/, people: STAFF, reason: 'Answers about the caller\'s own cases. For someone without cases it is empty.' },
  { match: /^taxguard_b2t_categories_list$/, people: STAFF, reason: 'The category list of the practice. It holds no client data.' },
  { match: /^taxguard_security_(enqueue|record|event_record)$/, people: ['unrelated client', ...STAFF, 'other practice client', 'other practice administrator', 'disabled administrator', 'unknown person'], reason: 'The person is the subject of the event, not the one asking. The server records events about anyone in the practice, including refused people.' },
];
/** An answer that holds no record, for example a search without matches, discloses nothing even when it equals the real one. */
const EMPTY = { test: sample => sample.length < 220 && /"(matches|items|cases|notifications|clients)":\[\]|^\{"step":"none"\}$/.test(sample) };

/**
 * Functions that name no acting person, so there is nobody to replace. Only the server role may execute them, which
 * src/tests-db/functionPrivileges.db.test.ts proves by really calling each one as both browser roles.
 */
const NO_PERSON = {
  'Background work of the server: jobs, scans, security events and clean-up.': ['taxguard_job_claim', 'taxguard_job_complete', 'taxguard_job_fail', 'taxguard_mfa_job_claim', 'taxguard_mfa_job_report',
    'taxguard_doc_scan_backlog', 'taxguard_doc_scan_complete', 'taxguard_doc_scan_request', 'taxguard_doc_propose_extraction', 'taxguard_security_dispatch', 'taxguard_security_outbox_metrics', 'taxguard_contact_purge_expired'],
  'A payment message of the provider. Its signature was checked first, and the invoice decides the practice and the client.': ['taxguard_pay_apply_event'],
  'Public forms, which anyone may send; the server limits rate and size first.': ['taxguard_consult_submit', 'taxguard_contact_submit'],
  'A session record, ended by the holder of the token.': ['taxguard_revoke_session'],
  'Checks of the server itself that return no client data.': ['taxguard_rate_limit_hit', 'taxguard_schema_readiness', 'taxguard_onb_client_ready'],
};
const noPerson = new Map(Object.entries(NO_PERSON).flatMap(([reason, names]) => names.map(name => [name, reason])));

const production = [...productionFunctionCallers().keys()];
const functions = new Map(production.map(name => [name, { controls: 0, refused: 0, inputOnly: 0, notExecuted: 0, answeredEmpty: 0, byDesign: {}, failures: [] }]));
let replays = 0;
for (const name of fs.readdirSync(dir).filter(n => /^authz-.*\.jsonl$/.test(n))) {
  for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter(Boolean)) {
    const entry = JSON.parse(line);
    if (!entry.ok) continue;
    const f = functions.get(entry.fn);
    if (!f) continue;
    f.controls++;
    for (const p of entry.people) {
      if (p.outcome === 'NOT_EXECUTED') { f.notExecuted++; continue; }
      replays++;
      if (p.outcome === 'REFUSED') {
        // Everything but the person was valid, so only a complaint about the shape of the person's own identifier is an input check.
        if (p.code !== 'P0001' || /INPUT_INVALID$|_INVALID_INPUT$/.test(p.message ?? '')) f.inputOnly++; else f.refused++;
        continue;
      }
      const touched = p.writes?.length > 0, disclosed = p.markers?.length > 0;
      const rule = BY_DESIGN.find(r => r.match.test(entry.fn) && r.people.includes(p.person));
      if (disclosed || ((touched || (p.sameAnswer && !EMPTY.test(p.sample ?? ''))) && !rule)) f.failures.push({ person: p.person, writes: p.writes, markers: p.markers, sameAnswer: p.sameAnswer });
      else if (rule) f.byDesign[p.person] = rule.reason;
      else f.answeredEmpty++;
    }
  }
}
const list = [...functions].map(([name, f]) => ({ name, ...f, ...(noPerson.has(name) ? { justification: noPerson.get(name) } : {}), result: f.failures.length ? 'FAILED' : f.controls === 0 ? (noPerson.has(name) ? 'NOT_APPLICABLE_WITH_JUSTIFICATION' : 'NOT_EXECUTED') : Object.keys(f.byDesign).length ? 'PASSED_WITH_LISTED_EXCEPTIONS'
  : f.refused ? 'UNAUTHORIZED_ACCESS_DENIED' : f.inputOnly ? 'INPUT_VALIDATION_ONLY' : 'ANSWERED_WITHOUT_CLIENT_DATA' }));
const counts = {};
for (const f of list) counts[f.result] = (counts[f.result] ?? 0) + 1;
const report = { productionFunctions: list.length, authorizedControlPassed: list.filter(f => f.controls).length, outsiderReplays: replays,
  refused: list.reduce((n, f) => n + f.refused, 0), inputValidationOnly: list.reduce((n, f) => n + f.inputOnly, 0), counts, notExecuted: list.filter(f => f.result === 'NOT_EXECUTED').map(f => f.name), functions: list };
if (output) fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ ...report, functions: undefined }, null, 1));
const failed = list.filter(f => f.failures.length);
for (const f of failed) console.error(`FAILED ${f.name}: ${JSON.stringify(f.failures[0])}`);
if (failed.length || report.notExecuted.length) process.exitCode = 1;
