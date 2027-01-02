import React from 'react';
import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

type DeadlineRow = { deadline_id: string; category: string; authority_type: string; due_at: string;
  recorded_status: string; days_remaining: number; state: string };
const states = ['MET', 'WAIVED', 'OVERDUE', 'DUE_TODAY', 'DUE_SOON', 'UPCOMING'];

function isDeadlineRow(row: unknown): row is DeadlineRow {
  if (!row || typeof row !== 'object') return false;
  const r = row as DeadlineRow;
  return typeof r.deadline_id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(r.deadline_id) &&
    typeof r.category === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(r.category) &&
    typeof r.authority_type === 'string' && ['STATUTORY','PROVIDER','CLIENT_COMMITMENT','INTERNAL','ESTIMATED','MANUAL'].includes(r.authority_type) &&
    typeof r.due_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.due_at) &&
    Number.isFinite(Date.parse(r.due_at)) && ['PENDING','OVERDUE','MET','WAIVED'].includes(r.recorded_status) &&
    Number.isSafeInteger(r.days_remaining) && states.includes(r.state);
}

function deadlineEvidence(advisory: ClientWorkforceAdvisory) {
  const snapshot = advisory.structured_data?.recorded_deadline_snapshot as { source?: unknown; as_of_utc_date?: unknown; rows?: unknown } | null;
  if (!snapshot || snapshot.source !== 'taxguard_deadlines' || typeof snapshot.as_of_utc_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.as_of_utc_date) || !Array.isArray(snapshot.rows) ||
      snapshot.rows.length > 200 || !snapshot.rows.every(isDeadlineRow) ||
      new Set(snapshot.rows.map(row => row.deadline_id)).size !== snapshot.rows.length) return null;
  return { date: snapshot.as_of_utc_date, rows: snapshot.rows as DeadlineRow[] };
}
export function canAcknowledgeDeadlines(advisory: ClientWorkforceAdvisory): boolean {
  return Boolean(advisory.permitted_decisions.includes('ACKNOWLEDGE') && deadlineEvidence(advisory)?.rows.length &&
    advisory.structured_data.recorded_acknowledgement_allowed === true);
}

export function DeadlineEvidenceReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const evidence = deadlineEvidence(advisory);
  return <section aria-label="Recorded deadline evidence" className="space-y-2 text-slate-200">
    <p>Recorded practice deadlines only. The separate calendar preview is unverified; acknowledgement does not establish a statutory due date, pay, file or send an escalation.</p>
    {!evidence?.rows.length ? <p role="alert">No recorded case deadlines available for acknowledgement. Refer for reconciliation.</p> : <>
      <p>As of {evidence.date} UTC · {evidence.rows.filter(row => ['OVERDUE','DUE_TODAY','DUE_SOON'].includes(row.state)).length} need timely attention.</p>
      <div className="max-h-72 overflow-auto" tabIndex={0} role="region" aria-label="Recorded deadline table">
        <table className="w-full text-left text-sm">
          <caption>Case deadline evidence (UTC calendar days, 14-day review window)</caption>
          <thead><tr><th scope="col">Record</th><th scope="col">Due (UTC)</th><th scope="col">Recorded / alert</th></tr></thead>
          <tbody>{evidence.rows.map(row => <tr key={row.deadline_id} className="border-t border-slate-700">
            <th scope="row" className="break-all py-2">{row.category.replaceAll('_',' ')} · {row.deadline_id}<span className="block">{row.authority_type}</span></th>
            <td>{row.due_at.replace('T', ' ').replace('Z','')}</td><td>{row.recorded_status} / {row.state.replaceAll('_',' ')} · {row.days_remaining} days</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>;
}
