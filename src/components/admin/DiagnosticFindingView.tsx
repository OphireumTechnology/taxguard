import React, { useState } from 'react';
import { certainty, checkById, FINDING_MOVES, reproduction, type Certainty, type FindingState } from '../../shared/diagnosticCatalog';
import type { FindingDetail } from '../../services/diagnosticsService';
import { time, words } from './DiagnosticsOverviewView';

const STEP: Record<FindingState, string> = {
  DETECTED: 'Detected', INVESTIGATING: 'Start investigation', VALIDATED: 'Confirm, with the cause', RECOMMENDED: 'Recommend a correction', APPROVED: 'Approve the correction', REPAIRED: 'Record the repair', TESTED: 'Record the test',
  VERIFIED: 'Verify', REPORTED: 'Report and close', FALSE_POSITIVE_PROPOSED: 'Propose as false alarm', FALSE_POSITIVE: 'Confirm the false alarm',
};
const CERTAINTY: Record<Certainty, string> = { SUSPECTED: 'Suspected: measured, not yet confirmed by a person', CONFIRMED: 'Confirmed by a person', EXTERNAL: 'External: the answer comes from another service', FALSE_ALARM: 'False alarm' };
/** Steps that the person who did the step before may not do. The database enforces it; here it is only said in time. */
const needsAnother = (f: FindingDetail, to: FindingState, me: string) => (to === 'APPROVED' && f.recommendedBy === me) || (to === 'VERIFIED' && f.repairedBy === me)
  || (to === 'FALSE_POSITIVE' && [...f.events].reverse().find(e => e.to === 'FALSE_POSITIVE_PROPOSED')?.actor === me);

export function DiagnosticFindingView({ finding: f, me, busy, onStep, onClose }: { finding: FindingDetail; me: string; busy: boolean; onStep: (to: FindingState, note: string, reference: string) => void; onClose: () => void }) {
  const [note, setNote] = useState(''), [reference, setReference] = useState('');
  const check = checkById.get(f.checkId), steps = FINDING_MOVES[f.state] ?? [], waiting = steps.filter(to => needsAnother(f, to, me)), needsReference = steps.some(s => s === 'REPAIRED' || s === 'TESTED');
  const facts: Array<[string, React.ReactNode]> = [
    ['Expected', `${check?.title ?? 'Check of an earlier version'} (${f.checkId})`], ['Found', f.subject + (f.detail ? `: ${f.detail}` : '')], ['Severity', words(f.severity)], ['Effect', check?.impact ?? '—'], ['Certainty', CERTAINTY[certainty(f.checkId, f.state)]], ['State', words(f.state)], ['In the last measurement', f.present ? 'Still there' : 'No longer there'],
    ['Who may repair it', f.repairClass === 'DEVELOPMENT_REVERSIBLE' ? 'A tool in a development checkout, after approval' : 'Only people'], ['First seen', time(f.firstSeenAt)], ['Last measured', time(f.lastMeasuredAt)], ['Version', f.measuredCommit ? <code>{f.measuredCommit.slice(0, 8)}</code> : 'Unknown'], ['Environment', f.measuredEnvironment ?? 'Unknown'], ['How to measure it again', check ? reproduction(check) : '—'], ['Opened again', `${f.timesReopened} times`],
    ['Usual correction', check?.recommendation ?? '—'], ['How a repair is proved', check?.regression ?? '—'], ['Cause', f.rootCause ?? '—'], ['Recommended correction', f.recommendation ?? '—'], ['Repair', f.repairReference ?? '—'], ['Test', f.testReference ?? '—'],
  ];
  return <section aria-labelledby="diag-finding" className="space-y-3 border border-slate-700 rounded-xl p-4">
    <div className="flex justify-between gap-3"><h2 id="diag-finding" className="text-base font-semibold text-white">Finding {f.checkId}: {f.subject}</h2><button type="button" onClick={onClose} className="p-2 rounded-lg border border-slate-500">Close finding</button></div>
    <dl className="grid sm:grid-cols-[12rem_1fr] gap-x-4 gap-y-1">{facts.map(([k, v]) => <React.Fragment key={k}><dt className="text-slate-400">{k}</dt><dd className="break-words">{v}</dd></React.Fragment>)}</dl>
    {steps.length > 0 ? <form onSubmit={e => e.preventDefault()} className="space-y-2">
      <label className="flex flex-col">Note for the next step (no names of clients, no taxpayer numbers)<textarea value={note} onChange={e => setNote(e.target.value)} minLength={5} maxLength={1000} className="text-slate-900" /></label>
      {needsReference && <label className="flex flex-col">Reference: change, record or test run<input value={reference} onChange={e => setReference(e.target.value)} maxLength={200} className="text-slate-900" /></label>}
      {waiting.length > 0 && <p role="status">{waiting.map(s => STEP[s]).join(', ')}: another administrator has to do this.</p>}
      <div className="flex flex-wrap gap-2">{steps.map(to => <button key={to} type="button" disabled={busy || note.trim().length < 5 || waiting.includes(to) || ((to === 'REPAIRED' || to === 'TESTED') && !reference.trim())} onClick={() => onStep(to, note.trim(), reference.trim())}
        className="p-2 rounded-lg border border-slate-500 disabled:opacity-60">{to === 'INVESTIGATING' && f.state !== 'DETECTED' ? 'Back to investigation' : STEP[to]}</button>)}</div>
    </form> : <p>This finding is closed. It opens again by itself when a diagnosis finds it again.</p>}
    <h3 className="font-semibold text-white">History</h3>
    <ol className="space-y-1">{f.events.map((e, i) => <li key={i}>{time(e.at)} {words(e.action)}{e.action === 'MOVED' ? ` to "${words(e.to)}"` : ''} by {e.actor}{e.note ? `: ${e.note}` : ''}{e.reference ? ` (${e.reference})` : ''}</li>)}</ol>
  </section>;
}
