/**
 * The ten diagnostic modules (DAG01 to DAG10) and every check they make. Each check is a fixed rule with a yes-or-no
 * answer; no language model takes part. A check that could not be made says NOT_MEASURED and never counts as passed.
 *
 * Where a check gets its evidence:
 *  - DATABASE: read by taxguard_diagnostic_collect (proposal 20261226160000) in the database of this server
 *  - RUNTIME: the state codes and counts this server already reports to operational administrators
 *  - REPOSITORY: a file made by `npm run diagnostics:collect` from the record of the complete check of one commit
 */
export const DIAGNOSTIC_MODULES = [
  { id: 'DAG01', name: 'Source code', area: 'Application' }, { id: 'DAG02', name: 'Database and functions', area: 'Database' },
  { id: 'DAG03', name: 'Security', area: 'Security' }, { id: 'DAG04', name: 'AI workforce', area: 'AI workforce' },
  { id: 'DAG05', name: 'Tax workflow', area: 'Tax workflow' }, { id: 'DAG06', name: 'Rules and compliance', area: 'Compliance' },
  { id: 'DAG07', name: 'Portals and browser', area: 'Portals' }, { id: 'DAG08', name: 'Build and automated checks', area: 'CI/CD' },
  { id: 'DAG09', name: 'Migration and recovery', area: 'Migration' }, { id: 'DAG10', name: 'Executive overview', area: 'Release' },
] as const;
export type DiagnosticModuleId = typeof DIAGNOSTIC_MODULES[number]['id'];
export type DiagnosticSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export const SEVERITIES: readonly DiagnosticSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
export type EvidenceSource = 'DATABASE' | 'RUNTIME' | 'REPOSITORY';
/** DEVELOPMENT_REVERSIBLE: a tool may repair it in a development checkout, after approval. HUMAN_ONLY: only people do. */
export type RepairClass = 'DEVELOPMENT_REVERSIBLE' | 'HUMAN_ONLY';
export interface DiagnosticCheck {
  id: string; module: DiagnosticModuleId; title: string; severity: DiagnosticSeverity; source: EvidenceSource; repair: RepairClass;
  /** What to do about a finding. */
  recommendation: string;
  /** How a repair is proved. */
  regression: string;
  /** REPOSITORY checks: the parts of the complete check that answer them. */
  suites?: readonly string[];
}
const check = (id: string, severity: DiagnosticSeverity, source: EvidenceSource, title: string, recommendation: string, regression: string,
  more: { suites?: readonly string[]; repair?: RepairClass } = {}): DiagnosticCheck =>
  ({ id, module: id.slice(0, 5) as DiagnosticModuleId, title, severity, source, recommendation, regression, repair: more.repair ?? 'HUMAN_ONLY', ...(more.suites ? { suites: more.suites } : {}) });
const again = 'Repeat the diagnosis; the finding must be gone.';
const suite = (id: string, severity: DiagnosticSeverity, title: string, suites: readonly string[], repair: RepairClass = 'HUMAN_ONLY') =>
  check(id, severity, 'REPOSITORY', title, 'Read the log of the failed part, find the cause and repair it. Do not change what the test expects without a reason on record.',
    `npm run verify -- --only ${suites.join(',')}`, { suites, repair });

export const DIAGNOSTIC_CHECKS: readonly DiagnosticCheck[] = Object.freeze([
  suite('DAG01-01', 'HIGH', 'The program code has no type errors', ['typecheck']),
  suite('DAG01-02', 'HIGH', 'Unit and interface tests pass', ['unit']),
  suite('DAG01-03', 'HIGH', 'No known weakness in the packages used', ['audit', 'dependency']),
  check('DAG02-01', 'CRITICAL', 'DATABASE', 'Every table has row security switched on', 'Prepare a migration proposal that switches it on, with an isolation test.', again),
  check('DAG02-02', 'HIGH', 'DATABASE', 'Functions with raised rights use a fixed search path', 'Prepare a migration proposal that sets search_path on the function.', again),
  check('DAG02-03', 'HIGH', 'DATABASE', 'No index is broken', 'Build the index again outside working hours, after approval.', again),
  check('DAG02-04', 'MEDIUM', 'DATABASE', 'Every rule for stored data has been checked against the existing rows', 'Review the old rows, then validate the constraint in an approved migration.', again),
  check('DAG02-05', 'MEDIUM', 'DATABASE', 'Every table has a primary key', 'Prepare a migration proposal that adds one.', again),
  suite('DAG02-06', 'HIGH', 'Database tests pass and cover every function that is called', ['db1', 'db2', 'db3', 'functions', 'rpc-coverage']),
  suite('DAG02-07', 'HIGH', 'Repeated and simultaneous requests are safe', ['races']),
  check('DAG03-01', 'CRITICAL', 'DATABASE', 'Browser roles cannot run functions with raised rights', 'Withdraw the right in an approved migration, unless a reviewed reason exists.', again),
  check('DAG03-02', 'CRITICAL', 'DATABASE', 'Browser roles cannot write to tables directly', 'Withdraw the right in an approved migration.', again),
  check('DAG03-03', 'HIGH', 'RUNTIME', 'No security event was lost', 'Check the event store and its queue; do not restart before the counts are saved.', again),
  suite('DAG03-04', 'CRITICAL', 'No secret in files, new commits or the website', ['secrets', 'secrets-build', 'secrets-commits']),
  suite('DAG03-05', 'CRITICAL', 'Forbidden requests are refused, across practices, clients and roles', ['authorization', 'security', 'boundary']),
  check('DAG04-01', 'HIGH', 'RUNTIME', 'All 61 agents are defined and A39 stays reserved', 'Compare the agent list with the approved one.', again),
  check('DAG04-02', 'HIGH', 'DATABASE', 'No agent decision was made by the person who ran the agent', 'Have another person review the advice again.', again),
  check('DAG04-03', 'MEDIUM', 'DATABASE', 'No agent job has failed or stopped halfway', 'Read the error code of the job. Repeat it only when the cause is known.', again),
  suite('DAG04-04', 'HIGH', 'Agents work through the screens and refuse forbidden use', ['workforce']),
  check('DAG05-01', 'HIGH', 'DATABASE', 'The stage of each case agrees with its history', 'Compare the case with its stage history. A person decides which one is right.', again),
  check('DAG05-02', 'HIGH', 'DATABASE', 'Preparer and reviewer of a case are different people', 'A manager assigns another reviewer.', again),
  check('DAG05-03', 'MEDIUM', 'DATABASE', 'No background job is stuck after its last attempt', 'Find the cause, then queue the job again in the job list.', again),
  suite('DAG05-04', 'HIGH', 'The way from the documents to the tax form passes again and again', ['form-mapping-15-1', 'form-mapping-15-2', 'form-mapping-15-3']),
  check('DAG06-01', 'HIGH', 'DATABASE', 'No letter from a tax office is overdue', 'Open the letter in the case and finish the answer.', again),
  suite('DAG06-02', 'MEDIUM', 'Requirements, controls and brand rules agree with the code', ['trace', 'controls', 'branding', 'whitelabel']),
  suite('DAG07-01', 'HIGH', 'Client, accountant, reviewer and manager portals pass in the browser', ['e2e-default', 'e2e-provider', 'e2e-devonly']),
  suite('DAG07-02', 'HIGH', 'Administrator portals and every menu pass in the browser', ['e2e-superadmin', 'e2e-audit']),
  check('DAG07-03', 'HIGH', 'RUNTIME', 'This server has answered without internal errors since its start', 'Look up the error reference in the server log.', again),
  suite('DAG07-04', 'MEDIUM', 'The server keeps answering when many people use it', ['load']),
  suite('DAG08-01', 'HIGH', 'The program can be built', ['build']),
  suite('DAG08-02', 'MEDIUM', 'Generated files and rules for integration are current', ['manifest', 'guard', 'format'], 'DEVELOPMENT_REVERSIBLE'),
  check('DAG08-03', 'HIGH', 'REPOSITORY', 'All checks at GitHub passed for this commit', 'Read the failed check at GitHub and repair the cause.', 'Push the repair and wait for the checks.'),
  suite('DAG09-01', 'CRITICAL', 'Migrations apply in order and can be taken back', ['relcand']),
  suite('DAG09-02', 'CRITICAL', 'Backup and restore work', ['backup', 'recovery']),
  check('DAG09-03', 'MEDIUM', 'RUNTIME', 'The database has every part this server needs', 'Apply the approved migrations. Without approval, leave the part closed.', again),
  check('DAG10-01', 'CRITICAL', 'REPOSITORY', 'No critical or high release blocker is open', 'See the gap list: each entry names who has to act.', 'The entry is closed in the gap list with its proof.'),
]);
export const checkById = new Map(DIAGNOSTIC_CHECKS.map(c => [c.id, c]));

export type CheckOutcome = 'PASS' | 'FINDING' | 'NOT_MEASURED';
export interface CheckSubject { subject: string; detail?: string }
export interface CheckResult { checkId: string; outcome: CheckOutcome; subjects?: CheckSubject[]; /** More were found than are listed. */ truncated?: boolean; reason?: string }

/** Detect, investigate, validate, recommend, approve, repair, test, verify, report. */
export const FINDING_STATES = ['DETECTED', 'INVESTIGATING', 'VALIDATED', 'RECOMMENDED', 'APPROVED', 'REPAIRED', 'TESTED', 'VERIFIED', 'REPORTED', 'FALSE_POSITIVE_PROPOSED', 'FALSE_POSITIVE'] as const;
export type FindingState = typeof FINDING_STATES[number];
/** The database enforces the same table; a test compares them. */
export const FINDING_MOVES: Readonly<Record<FindingState, readonly FindingState[]>> = Object.freeze({
  DETECTED: ['INVESTIGATING'], INVESTIGATING: ['VALIDATED', 'FALSE_POSITIVE_PROPOSED'], VALIDATED: ['RECOMMENDED', 'FALSE_POSITIVE_PROPOSED'],
  RECOMMENDED: ['APPROVED', 'INVESTIGATING'], APPROVED: ['REPAIRED', 'INVESTIGATING'], REPAIRED: ['TESTED', 'INVESTIGATING'], TESTED: ['VERIFIED', 'INVESTIGATING'],
  VERIFIED: ['REPORTED'], REPORTED: [], FALSE_POSITIVE_PROPOSED: ['FALSE_POSITIVE', 'INVESTIGATING'], FALSE_POSITIVE: ['INVESTIGATING'],
});
export const CLOSED_STATES: readonly FindingState[] = ['VERIFIED', 'REPORTED', 'FALSE_POSITIVE'];
