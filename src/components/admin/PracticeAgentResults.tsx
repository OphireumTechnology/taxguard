import React, { useCallback, useEffect, useRef, useState } from 'react';
import { aiWorkforceService, workforceErrorMessage, type ClientPracticeResult } from '../../services/aiWorkforceService';

const LABEL: Record<string, string> = { ACKNOWLEDGE: 'Acknowledge', ESCALATE: 'Escalate', DISMISS: 'Dismiss', REJECT_PROPOSAL: 'Reject', RETURN_FOR_CORRECTION: 'Return for correction', APPROVE_PROPOSAL: 'Approve' };
const time = (at: string) => at.slice(0, 16).replace('T', ' ');

/** The stored results of the agents that examine the practice. Another person than the one who ran the check judges each of them. */
export const PracticeAgentResults: React.FC<{ version: number }> = ({ version }) => {
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error'; items: ClientPracticeResult[]; message?: string }>({ status: 'loading', items: [] });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    try { const items = await aiWorkforceService.listPracticeResults(); if (mine === asked.current) setList({ status: 'ready', items }); }
    catch (e) { if (mine === asked.current) setList({ status: 'error', items: [], message: workforceErrorMessage(e) }); }
  }, []);
  useEffect(() => { void load(); return () => { asked.current++; }; }, [load, version]);
  const decide = async ({ advisory }: ClientPracticeResult, decision: string) => {
    if (busy) return;
    setBusy(true); setNotice(null);
    try {
      await aiWorkforceService.recordDecision(advisory.advisory_id, { request_id: `practice-${advisory.advisory_id}`, agent_id: advisory.agent_id, scope: advisory.scope,
        expected_evidence_fingerprint: advisory.evidence_fingerprint, decision, rationale: (notes[advisory.advisory_id] ?? '').trim() });
      setNotice({ error: false, text: `Decision on ${advisory.agent_id} recorded.` }); setNotes(n => ({ ...n, [advisory.advisory_id]: '' }));
    } catch (e) { setNotice({ error: true, text: workforceErrorMessage(e) }); }
    finally { setBusy(false); await load(); }
  };
  return <section aria-labelledby="practice-results-heading" className="rounded-lg border border-slate-700 bg-[#071A2E]/80 p-3 space-y-2">
    <h3 id="practice-results-heading" className="font-semibold text-[#D4A843]">Results of these checks</h3>
    <p className="text-slate-300">The last 20 results. A person who did not run the check decides on it. A decision changes nothing in the practice by itself.</p>
    {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-amber-300' : 'text-emerald-300'}>{notice.text}</p>}
    {list.status === 'loading' && <p role="status">Loading results…</p>}
    {list.status === 'error' && <p role="alert">{list.message} <button type="button" className="underline" onClick={() => { setList({ status: 'loading', items: [] }); void load(); }}>Load again</button></p>}
    {list.status === 'ready' && list.items.length === 0 && <p>No check has been run yet.</p>}
    {list.items.length > 0 && <ul className="space-y-2">{list.items.map(item => {
      const a = item.advisory, name = `${a.agent_id} of ${time(a.created_at)}`, note = notes[a.advisory_id] ?? '';
      return <li key={a.advisory_id} className="rounded border border-slate-700 bg-[#0A223D] p-2.5 space-y-1">
        <p className="font-semibold text-white">{a.agent_id} · {a.agent_name} · {time(a.created_at)} · run by {a.requested_by}</p>
        <p>{a.summary}</p>
        {item.decisions.map(d => <p key={d.decision_id}>{LABEL[d.decision] ?? d.decision} by {d.reviewer_uid}, {time(d.recorded_at)}: {d.rationale}</p>)}
        {item.decisions.length === 0 && item.own && <p>Waiting for another person. You ran this check.</p>}
        {item.decisions.length === 0 && !item.own && <div role="group" aria-label={`Decision on ${name}`} className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[200px]">Reason (at least 10 characters, recorded)
            <input value={note} disabled={busy} maxLength={2000} onChange={e => setNotes(n => ({ ...n, [a.advisory_id]: e.target.value }))} className="block w-full rounded border border-slate-600 bg-[#06182B] px-2 py-1 text-white" /></label>
          {a.permitted_decisions.map(d => <button key={d} type="button" disabled={busy || note.trim().length < 10} onClick={() => void decide(item, d)} className="rounded border border-slate-500 px-2 py-1 text-slate-200 disabled:opacity-50">{LABEL[d] ?? d}</button>)}
        </div>}
      </li>;
    })}</ul>}
  </section>;
};
