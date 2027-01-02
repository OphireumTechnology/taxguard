import React from 'react';
import { checkById, DIAGNOSTIC_CHECKS, DIAGNOSTIC_MODULES, DIAGNOSTIC_VIEWS, SEVERITIES } from '../../shared/diagnosticCatalog';
import type { DiagnosticsOverview, ModuleView } from '../../services/diagnosticsService';

export const time = (at: string) => <time dateTime={at}>{at.slice(0, 16).replace('T', ' ')} UTC</time>;
export const words = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ');
const STATE: Record<ModuleView['state'], string> = { PASSED: 'All checks passed', FINDINGS: 'Findings', INCOMPLETE: 'No finding, but not everything was measured', NOT_MEASURED: 'Not measured' };
const EVIDENCE: Record<string, string> = {
  CURRENT: 'The results of tests and code checks belong to the version that is running.', NOT_CONFIGURED: 'No results of tests and code checks are set for this server.', EVIDENCE_UNREADABLE: 'The file with the results of tests and code checks cannot be read.',
  EVIDENCE_INVALID: 'The file with the results of tests and code checks is damaged.', EVIDENCE_CHANGED: 'The file with the results of tests and code checks was changed afterwards.', EVIDENCE_OF_UNCOMMITTED_CODE: 'The results belong to code that was not committed.',
  OTHER_VERSION: 'The results of tests and code checks belong to another version.', VERSION_UNKNOWN: 'This server does not know its own version, so results of tests cannot be matched to it.',
};
const head = (titles: string[]) => <thead><tr>{titles.map(h => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>;
const counts = (of: Record<string, number>, name: (k: string) => string) => Object.keys(of).length ? Object.entries(of).map(([k, n]) => `${name(k)}: ${n}`).join(', ') : 'None recorded';

const WAITING: Record<keyof DiagnosticsOverview['work']['waiting'], string> = { corrections: 'Corrections to approve', verifications: 'Repairs to verify', falseAlarms: 'False alarms to confirm', journalEntries: 'Journal entries to approve', invoices: 'Invoices to approve',
  credits: 'Credits to decide', documents: 'Documents to review', agentResults: 'Agent results to review' };
/** One line for several checks. What was not measured is always said. */
function viewText(checks: readonly string[], results: NonNullable<DiagnosticsOverview['lastRun']>['results']): string {
  const made = checks.map(id => results.find(r => r.checkId === id)), found = made.filter(r => r?.outcome === 'FINDING'), passed = made.filter(r => r?.outcome === 'PASS').length, missing = checks.length - found.length - passed;
  if (missing === checks.length) return 'Not measured';
  const rest = missing ? `, ${missing} not measured` : '';
  if (!found.length) return missing ? `${passed} of ${checks.length} checks passed${rest}` : checks.length === 1 ? 'Check passed' : `All ${checks.length} checks passed`;
  return found.map(r => `${r!.truncated ? 'more than ' : ''}${r!.subjects?.length ?? 0} finding${r!.subjects?.length === 1 ? '' : 's'} of ${r!.checkId}`).join(', ') + rest;
}

/** Only what was measured, with its source and time. What is missing says so; there is no score. */
export function DiagnosticsOverviewView({ data, onModule }: { data: DiagnosticsOverview; onModule: (module: string) => void }) {
  const { live } = data, lost = (live.securityEvents.failed ?? 0) + (live.securityEvents.dropped ?? 0);
  const open = SEVERITIES.filter(s => data.openBySeverity[s]).map(s => `${words(s)}: ${data.openBySeverity[s]}`).join(', ');
  const now: Array<[string, string]> = [
    ['Application', `Running for ${Math.floor(live.process.uptimeSeconds / 60)} minutes`], ['Internal errors since the start', live.serverErrors === null ? 'Not measured' : String(live.serverErrors)],
    ['Database', words(live.database.state)], ['Migrations', words(live.database.migrationReadiness)], ['Sign-in service', words(live.identity.state)], ['File store', words(live.storage.state)], ['File scanner', words(live.scanner.state)],
    ['AI provider', words(live.ai.state)], ['Security events', `${live.securityEvents.mode.startsWith('DURABLE') ? 'Stored durably' : 'In memory only'}, ${lost} lost`],
    ['Alerts', live.alerts.length ? live.alerts.map(a => words(a.condition)).join(', ') : 'None'],
  ];
  const waiting = (Object.keys(WAITING) as Array<keyof typeof WAITING>).filter(k => data.work.waiting[k] > 0);
  const blockers = data.lastRun?.results.find(r => r.checkId === 'DAG10-01');
  return <div className="space-y-6">
    <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="text-left py-2 text-sm font-semibold text-white">State of this server, measured {time(live.checkedAt)}</caption>
      {head(['Part', 'State'])}<tbody>{now.map(([name, value]) => <tr key={name} className="border-t border-slate-700"><th scope="row" className="p-2 font-normal">{name}</th><td className="p-2">{value}</td></tr>)}</tbody></table></div>

    <section aria-labelledby="diag-last" className="space-y-2"><h2 id="diag-last" className="text-base font-semibold text-white">Last diagnosis</h2>
      <p>{EVIDENCE[data.evidence.state] ?? EVIDENCE.EVIDENCE_INVALID}{data.evidence.collectedAt && <> They were collected {time(data.evidence.collectedAt)}.</>}</p>
      {!data.lastRun || !data.modules ? <p role="status">No diagnosis has been made yet. Nothing is shown in its place.</p> : <>
        <p>Made {time(data.lastRun.at)} by {data.lastRun.startedBy}{data.lastRun.serverCommit ? <> on version <code>{data.lastRun.serverCommit.slice(0, 8)}</code></> : ', version unknown'}.</p>
        <p>Release blockers: {!blockers || blockers.outcome === 'NOT_MEASURED' ? 'Not measured' : blockers.outcome === 'PASS' ? 'None in the gap list' : `${blockers.subjects?.length ?? 0} open (${blockers.subjects?.map(s => s.subject).join(', ')})`}</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="sr-only">Result by subject</caption>{head(['Subject', 'Result'])}
          <tbody>{DIAGNOSTIC_VIEWS.map(v => <tr key={v.name} className="border-t border-slate-700"><th scope="row" className="p-2 font-normal">{v.name}</th><td className="p-2">{viewText(v.checks, data.lastRun!.results)}</td></tr>)}</tbody></table></div>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="sr-only">Result of the ten modules</caption>{head(['Module', 'Result', 'Passed', 'Findings', 'Not measured', 'Most severe', 'Findings of the module'])}
          <tbody>{data.modules.map(m => <tr key={m.module} className="border-t border-slate-700"><th scope="row" className="p-2 font-normal">{m.module} {DIAGNOSTIC_MODULES.find(d => d.id === m.module)?.name}</th><td className="p-2">{STATE[m.state]}</td>
            <td className="p-2">{m.passed} of {m.checks}</td><td className="p-2">{m.findings}</td><td className="p-2">{m.notMeasured}</td><td className="p-2">{m.worst ? words(m.worst) : '—'}</td>
            <td className="p-2"><button type="button" onClick={() => onModule(m.module)} aria-label={`Show findings of ${m.module}`} className="underline">Show</button></td></tr>)}</tbody></table></div>
        <details><summary>All {DIAGNOSTIC_CHECKS.length} checks</summary><ul className="mt-2 space-y-1">{data.lastRun.results.map(r => <li key={r.checkId}><code>{r.checkId}</code> {checkById.get(r.checkId)?.title ?? 'Check of an earlier version'}:{' '}
          {r.outcome === 'PASS' ? 'passed' : r.outcome === 'FINDING' ? `${r.truncated ? 'more than ' : ''}${r.subjects?.length ?? 0} found` : `not measured${r.reason ? ` (${r.reason})` : ''}`}</li>)}</ul></details></>}
    </section>

    <section aria-labelledby="diag-work" className="space-y-1"><h2 id="diag-work" className="text-base font-semibold text-white">Work of this practice</h2>
      <p>Open findings: {open || 'None recorded'}</p><p>Cases by stage: {counts(data.casesByStage, k => `Stage ${k}`)}</p><p>Background jobs: {counts(data.jobsByStatus, words)}</p><p>Agent jobs: {counts(data.agentJobsByStatus, words)}</p></section>

    <section aria-labelledby="diag-waiting" className="space-y-1"><h2 id="diag-waiting" className="text-base font-semibold text-white">Waiting for a decision</h2>
      {waiting.length ? <ul className="space-y-1">{waiting.map(k => <li key={k}>{WAITING[k]}: {data.work.waiting[k]}</li>)}</ul> : <p>Nothing waits for a decision.</p>}
      {data.work.steps.length > 0 && <><h3 className="font-semibold text-white">Last steps of findings</h3><ol className="space-y-1">{data.work.steps.map((s, i) => <li key={i}>{time(s.at)} {s.checkId} {s.subject}: {words(s.to)} by {s.actor}{s.reference ? ` (${s.reference})` : ''}</li>)}</ol></>}</section>

    {data.history.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="text-left py-2 text-sm font-semibold text-white">Earlier diagnoses (the last {data.history.length})</caption>{head(['Time', 'Checks passed', 'Checks with findings', 'Not measured'])}
      <tbody>{[...data.history].reverse().map(h => <tr key={h.runId} className="border-t border-slate-700"><td className="p-2">{time(h.at)}</td><td className="p-2">{h.passed}</td><td className="p-2">{h.findings}</td><td className="p-2">{h.notMeasured}</td></tr>)}</tbody></table></div>}
  </div>;
}
