import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onTaxEngineChange, taxEngineMessage, taxEngineService, type CalculationRun, type CasePlan, type PlanInput } from '../../services/taxEngineService';
import type { CaseRole } from './CaseWorkpapersPanel';

/**
 * Tax planning of the case (proposal 20261231090000): what the approved rules of a stored calculation give if some facts were
 * different. The server calculates every scenario and the differences; the independent reviewer approves or returns the plan.
 * A projection is never a figure of a return, and the client does not see this part.
 */
type Scenario = { name: string; assumptions: string; values: Record<string, string> };
type Fact = { factPath: string; unit?: string };
const BLANK: Scenario = { name: '', assumptions: '', values: {} };
const EMPTY = { title: '', question: '', assessment: '', baselineRunId: '' };
const AMOUNT = /^-?\d{1,13}(\.\d{1,2})?$/;
const STATE: Record<CasePlan['status'], string> = { SUBMITTED: 'Waits for review', APPROVED: 'Approved', RETURNED: 'Returned', WITHDRAWN: 'Withdrawn' };
const REASON: Record<CasePlan['stale'][number], string> = { BASELINE_REJECTED: 'the calculation it starts from was rejected', EVIDENCE_CHANGED: 'a document behind the calculation changed', RULES_NOT_APPROVED: 'the rules it used are no longer the approved ones' };
const when = (v: string | null) => v ? new Date(v).toLocaleString() : '';
const signed = (v: string) => /^-?0*(\.0*)?$/.test(v) ? 'no change' : v.startsWith('-') ? v : '+' + v;

/** One stored plan. It shows only what the server stored and calculates nothing. */
export function PlanView({ plan: p, children }: { plan: CasePlan; children?: React.ReactNode }) {
  const old = p.stale.length > 0;
  return <article aria-label={`Plan ${p.number}: ${p.title}`} className="tg-conclusion">
    <h5>PLAN-{p.number} · {p.title} · <strong data-plan-status>{old ? 'Out of date' : STATE[p.status]}</strong></h5>
    <p>Written by {p.preparedBy}, {when(p.createdAt)}{p.reviewedBy ? ` · ${p.status === 'APPROVED' ? 'approved' : 'returned'} by ${p.reviewedBy}, ${when(p.reviewedAt)}` : ''}</p>
    {p.reviewNote && <p>Review note: {p.reviewNote}</p>}
    {old && <p role="note">Do not rely on this plan: {p.stale.map(r => REASON[r]).join('; ')}. Write a new one.</p>}
    {p.synthetic && <p role="note">Calculated with invented test rules, not with tax law.</p>}
    <dl>
      <dt>Question</dt><dd className="whitespace-pre-wrap break-words">{p.question}</dd>
      <dt>Assessment</dt><dd className="whitespace-pre-wrap break-words">{p.assessment}</dd>
    </dl>
    <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={`Figures of plan ${p.number}`}><table>
      <caption>Projections compared with the stored calculation {p.baselineRunId.slice(0, 8)}{p.baselineStatus === 'COMPUTED' ? ', which is not approved yet' : ''}</caption>
      <thead><tr><th scope="col">Result</th><th scope="col">Stored calculation</th>{p.scenarios.map(s => <th key={s.name} scope="col">{s.name}</th>)}</tr></thead>
      <tbody>{Object.keys(p.baselineOutputs).sort().map(k => <tr key={k}><th scope="row">{k}</th><td className="tabular-nums">{p.baselineOutputs[k]}</td>
        {p.scenarios.map(s => <td key={s.name} className="tabular-nums">{s.outputs[k]} ({signed(s.differences[k] ?? '')})</td>)}</tr>)}</tbody></table></div>
    <ul>{p.scenarios.map(s => <li key={s.name} className="break-words"><strong>{s.name}</strong>: {s.assumptions} Changed: {s.changes.map(c => `${c.factPath} from ${c.from ?? 'not entered'} to ${c.value}`).join('; ')}.</li>)}</ul>
    {children}
  </article>;
}

export function CasePlansPanel({ caseId, role }: { caseId: string; role: CaseRole }) {
  const [plans, setPlans] = useState<{ status: 'loading' | 'ready' | 'error'; items: CasePlan[]; message?: string }>({ status: 'loading', items: [] });
  const [runs, setRuns] = useState<{ status: 'loading' | 'ready' | 'error'; items: CalculationRun[]; message?: string }>({ status: 'loading', items: [] });
  const [facts, setFacts] = useState<{ status: 'none' | 'loading' | 'ready' | 'error'; items: Fact[]; message?: string }>({ status: 'none', items: [] });
  const [draft, setDraft] = useState(EMPTY);
  const [scenarios, setScenarios] = useState<Scenario[]>([BLANK]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null), newest = useRef(0);

  // A calculation that is recorded or decided elsewhere on the page changes what a plan can rest on.
  const load = useCallback(() => { const mine = ++newest.current, current = () => newest.current === mine;
    void taxEngineService.plans(caseId).then(items => { if (current()) setPlans({ status: 'ready', items }); }).catch(e => { if (current()) setPlans({ status: 'error', items: [], message: taxEngineMessage(e) }); });
    if (role === 'preparer') void taxEngineService.caseRuns(caseId).then(items => { if (current()) setRuns({ status: 'ready', items: items.filter(r => r.status !== 'REVIEW_REJECTED') }); })
      .catch(e => { if (current()) setRuns({ status: 'error', items: [], message: taxEngineMessage(e) }); }); }, [caseId, role]);
  useEffect(() => { load(); const stop = onTaxEngineChange(load); return () => { stop(); newest.current++; }; }, [load]);

  const base = runs.items.find(r => r.run_id === draft.baselineRunId), ruleSetId = base?.rule_set_id ?? '';
  const [again, setAgain] = useState(0);
  useEffect(() => { let current = true;
    if (!ruleSetId) { setFacts({ status: 'none', items: [] }); return; }
    setFacts({ status: 'loading', items: [] });
    taxEngineService.ruleSet(ruleSetId).then(r => { if (current) setFacts({ status: 'ready', items: (r.definition.inputs as Fact[] | undefined) ?? [] }); })
      .catch(e => { if (current) setFacts({ status: 'error', items: [], message: taxEngineMessage(e) }); });
    return () => { current = false; }; }, [ruleSetId, again]);

  const run = async (op: () => Promise<unknown>, success: string, after?: () => void) => {
    if (busy) return; setBusy(true); setNotice(null);
    // The stored change itself makes this part and the review list read again.
    try { await op(); setNotice({ error: false, text: success }); after?.();
      setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) heading.current?.focus(); }, 0); }
    catch (e) { setNotice({ error: true, text: taxEngineMessage(e) }); }
    finally { setBusy(false); }
  };
  const edit = (n: number, patch: Partial<Scenario>) => setScenarios(all => all.map((s, i) => i === n ? { ...s, ...patch } : s));
  const changes = (s: Scenario) => facts.items.flatMap(f => { const value = (s.values[f.factPath] ?? '').trim(); return value ? [{ factPath: f.factPath, value }] : []; });
  const names = scenarios.map(s => s.name.trim().toLowerCase());
  const complete = !!base && facts.status === 'ready' && draft.title.trim().length >= 3 && draft.question.trim().length >= 10 && draft.assessment.trim().length >= 10 && new Set(names).size === names.length
    && scenarios.every(s => s.name.trim().length >= 3 && s.assumptions.trim().length >= 10 && changes(s).length > 0 && changes(s).every(c => AMOUNT.test(c.value)));
  const input = (): PlanInput => ({ ...draft, scenarios: scenarios.map(s => ({ name: s.name, assumptions: s.assumptions, changes: changes(s) })) });
  const noteOf = (p: CasePlan) => (notes[p.planId] ?? '').trim();

  return <section aria-labelledby="case-plans-heading">
    <h4 id="case-plans-heading" ref={heading} tabIndex={-1}>Tax planning</h4>
    <p>What the approved rules would give if some amounts were different. These are projections for the case team. They are never figures of a return, and the client does not see them.</p>
    <div role="status" aria-label="Plan result">{notice && !notice.error && <p>{notice.text}</p>}</div>
    {notice?.error && <p role="alert">{notice.text}</p>}
    {role === 'preparer' && runs.status === 'error' && <p role="alert">{runs.message} <button type="button" onClick={load}>Retry</button></p>}
    {role === 'preparer' && runs.status === 'ready' && runs.items.length === 0 && <p role="status">A plan starts from a stored calculation. This case has none yet.</p>}
    {role === 'preparer' && runs.items.length > 0 && <form aria-label="Write a tax plan" className="tg-manager-controls" onSubmit={e => { e.preventDefault(); if (complete) void run(() => taxEngineService.createPlan(caseId, input()), 'Plan calculated, stored and sent for review.',
      () => { setDraft(EMPTY); setScenarios([BLANK]); }); }}>
      <label>Plan title<input required minLength={3} maxLength={200} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>Question to answer<textarea required minLength={10} maxLength={2000} value={draft.question} onChange={e => setDraft({ ...draft, question: e.target.value })} /></label>
      <label>Start from<select required value={base ? draft.baselineRunId : ''} onChange={e => { setDraft({ ...draft, baselineRunId: e.target.value }); setScenarios(all => all.map(s => ({ ...s, values: {} }))); }}><option value="">Select a stored calculation</option>
        {runs.items.map(r => <option key={r.run_id} value={r.run_id}>{r.run_id.slice(0, 8)} · {new Date(r.created_at).toLocaleString()} · {r.status === 'REVIEW_APPROVED' ? 'approved' : 'waits for review'}{r.synthetic ? ' (synthetic)' : ''}</option>)}</select></label>
      {facts.status === 'loading' && <p role="status">Loading the amounts of this calculation…</p>}
      {facts.status === 'error' && <p role="alert">{facts.message} <button type="button" onClick={() => setAgain(n => n + 1)}>Retry</button></p>}
      {base && facts.status === 'ready' && scenarios.map((s, n) => <fieldset key={n}><legend>Scenario {n + 1}</legend>
        <label>Name<input required minLength={3} maxLength={120} value={s.name} onChange={e => edit(n, { name: e.target.value })} /></label>
        <label>Assumptions<textarea required minLength={10} maxLength={2000} value={s.assumptions} onChange={e => edit(n, { assumptions: e.target.value })} /></label>
        {facts.items.map(f => <label key={f.factPath}>{f.factPath}{f.unit ? ` (${f.unit})` : ''}, stored: {base.inputs.find(i => i.factPath === f.factPath)?.value ?? 'not entered'}
          <input inputMode="decimal" placeholder="unchanged" value={s.values[f.factPath] ?? ''} onChange={e => edit(n, { values: { ...s.values, [f.factPath]: e.target.value } })} /></label>)}
        {scenarios.length > 1 && <button type="button" disabled={busy} onClick={() => setScenarios(all => all.filter((_, i) => i !== n))}>Remove scenario {n + 1}</button>}
      </fieldset>)}
      {base && facts.status === 'ready' && scenarios.length < 6 && <button type="button" disabled={busy} onClick={() => setScenarios(all => [...all, BLANK])}>Add a scenario</button>}
      <label>Assessment<textarea required minLength={10} maxLength={8000} value={draft.assessment} onChange={e => setDraft({ ...draft, assessment: e.target.value })} /></label>
      <p id="case-plan-hint">Every scenario needs its own name, its assumptions and at least one changed amount, such as 1250.00. A stored plan cannot be changed; write another one instead.</p>
      <button type="submit" disabled={busy || !complete} aria-describedby="case-plan-hint">{busy ? 'Working…' : 'Calculate and send for review'}</button>
    </form>}
    {plans.status === 'loading' && <p role="status">Loading plans…</p>}
    {plans.status === 'error' && <p role="alert">{plans.message} <button type="button" onClick={load}>Retry</button></p>}
    {plans.status === 'ready' && plans.items.length === 0 && <p role="status">This case has no tax plan yet.</p>}
    {plans.items.map(p => <PlanView key={p.planId} plan={p}>
      {role === 'preparer' && p.status === 'SUBMITTED' && <div className="tg-conclusion-actions"><button type="button" disabled={busy} onClick={() => run(() => taxEngineService.withdrawPlan(p.planId), 'Plan withdrawn.')}>Withdraw PLAN-{p.number}</button></div>}
      {role === 'reviewer' && p.status === 'SUBMITTED' && <form aria-label={`Review plan ${p.number}`} onSubmit={e => e.preventDefault()}>
        <label>Review note<textarea maxLength={2000} aria-describedby={`plan-note-${p.planId}`} value={notes[p.planId] ?? ''} onChange={e => setNotes(n => ({ ...n, [p.planId]: e.target.value }))} /></label>
        <button type="button" disabled={busy || p.stale.length > 0 || p.baselineStatus !== 'REVIEW_APPROVED'} aria-describedby={`plan-note-${p.planId}`} onClick={() => run(() => taxEngineService.reviewPlan(p.planId, 'approve', noteOf(p)), 'Plan approved.')}>Approve PLAN-{p.number}</button>
        <button type="button" disabled={busy || noteOf(p).length < 10} aria-describedby={`plan-note-${p.planId}`} onClick={() => run(() => taxEngineService.reviewPlan(p.planId, 'return', noteOf(p)), 'Plan returned.')}>Return PLAN-{p.number}</button>
        <p id={`plan-note-${p.planId}`}>{p.baselineStatus === 'COMPUTED' ? 'Decide on the calculation first; a plan can be approved only on an approved one. ' : ''}Returning a plan needs a note of at least 10 characters.</p>
      </form>}
    </PlanView>)}
  </section>;
}
