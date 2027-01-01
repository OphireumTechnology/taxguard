import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CaseReviewQueuePanel } from './CaseReviewQueuePanel';
import { CaseWorkpapersPanel } from './CaseWorkpapersPanel';
import { CasePlansPanel } from './CasePlansPanel';
import { CaseResearchPanel } from './CaseResearchPanel';
import { CaseReadinessPanel } from './CaseReadinessPanel';
import { CaseExceptionsPanel } from './CaseExceptionsPanel';
import { CaseFollowUpPanel } from './CaseFollowUpPanel';
import { caseMessage, caseService, checkLabel, dependencyLabel, restaffCandidates, stageLabel, type CaseDetail, type CaseQueueItem } from '../../services/caseService';
import { newPracticeKey, practiceService, type PracticeClientDetail } from '../../services/practiceService';
import { taxEngineMessage, taxEngineService, type CalculationRun } from '../../services/taxEngineService';
import { RunEvidence } from './RunEvidence';
import { StartCalculationForm } from './StartCalculationForm';
import { CaseConclusionsPanel } from './CaseConclusionsPanel';
import { CaseFormMappingPanel } from './CaseFormMappingPanel';
import { CaseDraftReturnPanel } from './CaseDraftReturnPanel';
import { StageThreeDuplicateAdvisoryPanel } from './StageThreeDuplicateAdvisoryPanel';
import { CaseAiWorkforcePanel } from './CaseAiWorkforcePanel';
import { useApp } from '../../context/AppContext';
import { useLatest, useNewest } from '../../utils/useLatest';

const label = (v: string) => v.replace(/_/g, ' ');

/** Work queue and canonical 18-stage case detail. Evidence is verified or recorded by the server. */
export function CaseWorkflowPanel() {
  const { currentUser } = useApp();
  const tenantId = (currentUser as { tenantId?: string } | null)?.tenantId || 'tenant_default';
  const [role, setRole] = useState('');
  const [queue, setQueue] = useState<{ status: 'loading' | 'ready' | 'error'; items: CaseQueueItem[]; message?: string }>({ status: 'loading', items: [] });
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [statement, setStatement] = useState('');
  const [reason, setReason] = useState('');
  const [caseNote, setCaseNote] = useState({ caseId: '', body: '', key: '' });
  const [returnStage, setReturnStage] = useState('');
  const [teamRole, setTeamRole] = useState<'preparer' | 'reviewer'>('reviewer');
  const [teamUser, setTeamUser] = useState('');
  const [team, setTeam] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; rows: PracticeClientDetail['team'] }>({ status: 'idle', rows: [] });
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedRef = useRef(selected); selectedRef.current = selected;

  const latestQueue = useLatest();
  const loadQueue = useCallback(() => {
    const wanted = latestQueue();
    setQueue(q => ({ ...q, status: 'loading' }));
    caseService.queue(role ? { role } : {}).then(r => { if (wanted()) setQueue({ status: 'ready', items: r.items }); }).catch(e => { if (wanted()) setQueue({ status: 'error', items: [], message: caseMessage(e) }); });
  }, [role, latestQueue]);
  const reloadQueue = useNewest(loadQueue);
  useEffect(() => { loadQueue(); }, [loadQueue]);
  const loadDetail = useCallback((caseId: string) => {
    setDetail(null); setConfirmed([]); setStatement('');
    caseService.detail(caseId).then(d => { if (selectedRef.current === caseId) setDetail(d); })
      .catch(e => { if (selectedRef.current === caseId) setNotice({ error: true, text: caseMessage(e) }); });
  }, []);
  useEffect(() => { if (selected) loadDetail(selected); }, [selected, loadDetail]);

  const run = async (op: () => Promise<unknown>, success: string) => {
    if (busy || !selected) return false;
    const caseId = selected;
    setBusy(true); setNotice(null);
    try { await op(); if (selectedRef.current === caseId) { setNotice({ error: false, text: success }); setReason(''); loadDetail(caseId); } reloadQueue(); return true; }
    catch (e) {
      // An earlier note, whose answer was lost, was saved with another text: show it, and let the next attempt be a new one.
      const recorded = (e as { code?: string })?.code === 'PRACTICE_IDEMPOTENCY_CONFLICT';
      if (recorded) setCaseNote(n => n.caseId === caseId ? { ...n, key: newPracticeKey() } : n);
      if (selectedRef.current === caseId) { setNotice({ error: true, text: caseMessage(e) }); if (recorded) loadDetail(caseId); }
      return false;
    }
    finally { setBusy(false); }
  };
  const c = detail?.case; const policy = detail?.stagePolicy;
  // Visibility only: the server decides who may restaff (managers and administrators) and re-checks every condition.
  const myRole = queue.items.find(q => q.caseId === selected)?.myRole;
  const managing = myRole === 'manager';
  // A draft belongs to the case it was written for.
  const noteText = c && caseNote.caseId === c.caseId ? caseNote.body : '';
  const teamClient = managing ? c?.clientId : undefined;
  const latestTeam = useLatest();
  const loadTeam = useCallback((clientId: string) => {
    const wanted = latestTeam();
    setTeam({ status: 'loading', rows: [] });
    practiceService.clientDetail(clientId).then(d => { if (wanted()) setTeam({ status: 'ready', rows: d.team }); }).catch(() => { if (wanted()) setTeam({ status: 'error', rows: [] }); });
  }, [latestTeam]);
  useEffect(() => { if (teamClient) loadTeam(teamClient); else setTeam({ status: 'idle', rows: [] }); }, [teamClient, loadTeam]);
  const candidates = c ? restaffCandidates(team.rows, c, teamRole) : [];
  // Tax calculation runs recorded for this case (proposal 033). They are advisory records: never used for a return.
  const [runs, setRuns] = useState<{ status: 'loading' | 'ready' | 'error'; items: CalculationRun[]; message?: string }>({ status: 'loading', items: [] });
  const [runNotes, setRunNotes] = useState<Record<string, string>>({});
  const runCase = c?.caseId;
  const loadRuns = useCallback((caseId: string) => {
    setRuns({ status: 'loading', items: [] });
    taxEngineService.caseRuns(caseId).then(items => { if (selectedRef.current === caseId) setRuns({ status: 'ready', items }); })
      .catch(e => { if (selectedRef.current === caseId) setRuns({ status: 'error', items: [], message: taxEngineMessage(e) }); });
  }, []);
  useEffect(() => { if (runCase) loadRuns(runCase); }, [runCase, loadRuns]);
  const decideRun = async (runId: string, decision: 'approve' | 'reject') => {
    if (busy || !selected) return;
    const caseId = selected, here = () => selectedRef.current === caseId;
    setBusy(true); setNotice(null);
    try { await taxEngineService.reviewRun(runId, decision, (runNotes[runId] ?? '').trim()); if (here()) setNotice({ error: false, text: decision === 'approve' ? 'Calculation run approved.' : 'Calculation run rejected.' });
      setRunNotes(n => ({ ...n, [runId]: '' })); if (here()) loadRuns(caseId); }
    catch (e) { if (here()) setNotice({ error: true, text: taxEngineMessage(e) }); }
    finally { setBusy(false); }
  };
  return <section aria-labelledby="case-workflow-heading" className="tg-manager-card">
    <h2 id="case-workflow-heading">Case Workflow</h2>
    <div className="tg-manager-controls"><label>Queue<select value={role} onChange={e => setRole(e.target.value)}><option value="">All my cases</option>
      <option value="preparer">As preparer</option><option value="reviewer">As reviewer</option></select></label><button type="button" onClick={loadQueue}>Refresh queue</button></div>
    {queue.status === 'loading' && <p role="status">Loading cases…</p>}
    {queue.status === 'error' && <p role="alert">{queue.message}</p>}
    {queue.status === 'ready' && queue.items.length === 0 && <p role="status">No cases in this queue.</p>}
    {queue.items.length > 0 && <div className="tg-manager-scroll max-w-full overflow-x-auto"><table><caption className="sr-only">Case work queue</caption>
      <thead><tr>{['Case', 'Client / year', 'Return', 'Stage', 'Status', 'My role', 'Next action', 'Next deadline'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{queue.items.map(q => <tr key={q.caseId}><td><button type="button" aria-pressed={selected === q.caseId} onClick={() => { setSelected(q.caseId); setNotice(null); }}>{q.caseId.slice(0, 16)}</button></td>
        <td>{q.clientName || q.clientId} / {q.taxYear}</td><td>{q.returnFamily ?? 'Not set'}</td><td>{stageLabel(q.activeStage)}</td><td>{q.status}</td><td>{q.myRole}</td>
        <td>{q.blockedDependency ? dependencyLabel(q.blockedDependency) : q.awaitingReviewer ? 'Reviewer attestation' : 'System-verified gate'}</td>
        <td>{q.nextDeadline ? q.nextDeadline.slice(0, 10) : 'None recorded'}</td></tr>)}</tbody></table></div>}

    {selected && <div aria-live="polite">
      {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {!detail && <p role="status">Loading case…</p>}
      {c && policy && <>
        <h3>{stageLabel(c.activeStage)} · {c.status}{c.holdReason ? ` (${c.holdReason})` : ''}</h3>
        <p>Preparer {c.preparerUid} · Reviewer {c.reviewerUid} · {c.returnFamily ?? 'return family not set'} · tax year {c.taxYear}</p>
        <CaseReviewQueuePanel key={'queue-' + c.caseId} caseId={c.caseId} />
        <ol className="tg-stage-list">{detail!.stages.map(s => <li key={s.stage} aria-current={s.stage === c.activeStage ? 'step' : undefined}>
          {stageLabel(s.stage)} — {label(s.status.toLowerCase())}{s.evidenceType ? ` (${label(s.evidenceType.toLowerCase())})` : ''}</li>)}</ol>
        {policy.evidence === 'BLOCKED' && <p role="status">{dependencyLabel(policy.dependency)}</p>}
        {policy.evidence === 'SYSTEM_VERIFIED' && <>
          <h4>Gate checks (computed from durable records)</h4>
          <ul>{Object.entries(detail!.pendingChecks || {}).map(([k, v]) => <li key={k}>{v ? 'Met' : 'Not met'}: {checkLabel(k)}</li>)}</ul>
          <button type="button" disabled={busy || c.status !== 'ACTIVE'} onClick={() => run(() => caseService.advance(c.caseId, c.activeStage, c.version), 'Stage completed.')}>Complete {stageLabel(c.activeStage)}</button>
        </>}
        {policy.evidence === 'HUMAN_ATTESTED' && <form onSubmit={e => { e.preventDefault(); void run(() => caseService.advance(c.caseId, c.activeStage, c.version, { confirmed, statement }), 'Stage attested and completed.'); }}>
          <fieldset><legend>Reviewer attestation for {stageLabel(c.activeStage)} (recorded as an attestation, not a system verification)</legend>
            {(policy.checklist || []).map(item => <label key={item}><input type="checkbox" checked={confirmed.includes(item)}
              onChange={e => setConfirmed(e.target.checked ? [...confirmed, item] : confirmed.filter(x => x !== item))} /> {label(item)}</label>)}
            <label>Attestation statement<textarea required minLength={10} maxLength={1000} value={statement} onChange={e => setStatement(e.target.value)} /></label>
          </fieldset>
          <button type="submit" disabled={busy || c.status !== 'ACTIVE'}>Attest and complete</button>
        </form>}
        <h4>Return or hold</h4>
        <label>Reason (recorded)<input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {c.activeStage > 1 && <><label>Return to stage<select value={returnStage} onChange={e => setReturnStage(e.target.value)}><option value="">Select</option>
          {Array.from({ length: c.activeStage - 1 }, (_, i) => i + 1).map(s => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></label>
          <button type="button" disabled={busy || !returnStage || reason.trim().length < 10} onClick={() => run(() => caseService.returnTo(c.caseId, Number(returnStage), c.version, reason), 'Case returned.')}>Return case</button></>}
        <button type="button" disabled={busy || reason.trim().length < 5 || !['ACTIVE', 'ON_HOLD'].includes(c.status)}
          onClick={() => run(() => caseService.hold(c.caseId, c.status === 'ACTIVE', c.version, reason), c.status === 'ACTIVE' ? 'Case placed on hold.' : 'Case resumed.')}>{c.status === 'ON_HOLD' ? 'Resume case' : 'Place on hold'}</button>
        {managing && <form aria-labelledby="case-team-heading" onSubmit={e => { e.preventDefault(); void run(() => caseService.restaff(c.caseId, teamRole, teamUser, c.version, reason), 'Case team updated.'); }}>
          <h4 id="case-team-heading">Case team</h4>
          <p>Engagement {c.engagementId} · tax year {c.taxYear}. Only people already assigned to this engagement and year in that role can take it over; the reason above is recorded.</p>
          <label>Role<select value={teamRole} onChange={e => { setTeamRole(e.target.value as 'preparer' | 'reviewer'); setTeamUser(''); }}><option value="preparer">Preparer (now {c.preparerUid})</option><option value="reviewer">Reviewer (now {c.reviewerUid})</option></select></label>
          <button type="button" disabled={team.status === 'loading'} onClick={() => loadTeam(c.clientId)}>Refresh team</button>
          {team.status === 'loading' && <p role="status">Loading the engagement team…</p>}
          {team.status === 'error' && <p role="alert">The engagement team could not be loaded. <button type="button" onClick={() => loadTeam(c.clientId)}>Retry</button></p>}
          {team.status === 'ready' && candidates.length === 0 && <p role="status">No one else holds the {teamRole} assignment for this engagement and year. Assign someone in Client Management first.</p>}
          {candidates.length > 0 && <label>New {teamRole}<select value={teamUser} onChange={e => setTeamUser(e.target.value)}><option value="">Select a person</option>
            {candidates.map(u => <option key={u} value={u}>{u}</option>)}</select></label>}
          <button type="submit" disabled={busy || !teamUser || reason.trim().length < 10 || !['ACTIVE', 'ON_HOLD'].includes(c.status)}>{busy ? 'Saving…' : 'Change case team'}</button>
        </form>}
        <section aria-labelledby="case-runs-heading">
          <h4 id="case-runs-heading">Tax calculation runs</h4>
          <p>Calculations from an approved rule set, recorded with their inputs and outputs for review. They are not used to prepare or file a return.</p>
          {runs.status === 'loading' && <p role="status">Loading calculation runs…</p>}
          {runs.status === 'error' && <p role="alert">{runs.message}</p>}
          {runs.status === 'ready' && runs.items.length === 0 && <p role="status">No calculation runs are recorded for this case.</p>}
          {runs.items.length > 0 && <table><caption className="sr-only">Calculation runs for this case</caption>
            <thead><tr>{['Recorded', 'Outputs', 'Status', 'Requested / reviewed by', 'Evidence', 'Review'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{runs.items.map(r => <tr key={r.run_id}>
              <td>{new Date(r.created_at).toLocaleString()}{r.synthetic ? ' (synthetic)' : ''}</td>
              <td>{Object.entries(r.outputs).map(([k, v]) => k + ' = ' + v).join('; ')}</td>
              <td>{r.status.replace(/_/g, ' ').toLowerCase()}{r.review_note ? ` · ${r.review_note}` : ''}</td>
              <td>{r.requested_by}{r.reviewed_by ? ` / ${r.reviewed_by}` : ''}</td>
              <td><RunEvidence key={r.run_id} runId={r.run_id} refreshKey={r.status} /></td>
              <td>{r.status === 'COMPUTED' && <form aria-label={`Review run ${r.run_id.slice(0, 8)}`} onSubmit={e => e.preventDefault()}>
                <label>Review note<textarea value={runNotes[r.run_id] ?? ''} maxLength={1000} onChange={e => setRunNotes(n => ({ ...n, [r.run_id]: e.target.value }))} /></label>
                <button type="button" disabled={busy || (runNotes[r.run_id] ?? '').trim().length < 10} onClick={() => decideRun(r.run_id, 'approve')}>Approve run</button>
                <button type="button" disabled={busy || (runNotes[r.run_id] ?? '').trim().length < 10} onClick={() => decideRun(r.run_id, 'reject')}>Reject run</button>
              </form>}</td></tr>)}</tbody></table>}
        </section>
        {myRole === 'preparer' && <StartCalculationForm key={'calculate-' + c.caseId} caseId={c.caseId} taxYear={c.taxYear} onRecorded={() => loadRuns(c.caseId)} />}
        <CaseExceptionsPanel key={'exceptions-' + c.caseId} caseId={c.caseId} />
        <CaseWorkpapersPanel key={'workpapers-' + c.caseId} caseId={c.caseId} role={myRole ?? 'manager'} />
        <CasePlansPanel key={'plans-' + c.caseId} caseId={c.caseId} role={myRole ?? 'manager'} />
        {/* Mounted per case: no research state carries over from another case. */}
        <CaseResearchPanel key={c.caseId} caseId={c.caseId} taxYear={c.taxYear} />
        <CaseReadinessPanel key={'readiness-' + c.caseId} caseId={c.caseId} taxYear={c.taxYear} />
        <CaseConclusionsPanel key={'conclusions-' + c.caseId} caseId={c.caseId} />
        <CaseFormMappingPanel key={'form-mapping-' + c.caseId} caseId={c.caseId} taxYear={c.taxYear} returnFamily={c.returnFamily ?? null} />
        <CaseDraftReturnPanel key={'draft-return-' + c.caseId} caseId={c.caseId} taxYear={c.taxYear} returnFamily={c.returnFamily ?? null} />
        <StageThreeDuplicateAdvisoryPanel key={'a10-' + c.caseId} tenantId={tenantId} clientId={c.clientId} caseId={c.caseId} taxYear={c.taxYear} activeStage={c.activeStage} />
        <CaseAiWorkforcePanel key={'workforce-' + c.caseId} tenantId={tenantId} clientId={c.clientId} caseId={c.caseId} taxYear={c.taxYear} activeStage={c.activeStage} />
        <CaseFollowUpPanel key={'follow-up-' + c.caseId} caseId={c.caseId} managing={managing} />
        <section aria-labelledby="case-notes-heading">
          <h4 id="case-notes-heading">Internal notes</h4>
          <p>Seen by the case team only, never by the client. A note cannot be changed or deleted.</p>
          {detail!.notes.length === 0 ? <p>No notes yet.</p> : <ul>{detail!.notes.map(n => <li key={n.noteId}>{n.body} — {n.authorUid}, {n.createdAt.slice(0, 16).replace('T', ' ')}</li>)}</ul>}
          <form aria-label="Add a case note" onSubmit={e => { e.preventDefault(); void run(() => caseService.addNote(c.caseId, noteText.trim(), caseNote.key), 'Note added.').then(saved => { if (saved) setCaseNote(n => n.key === caseNote.key ? { caseId: '', body: '', key: '' } : n); }); }}>
            <label>New note<textarea value={noteText} maxLength={4000} onChange={e => setCaseNote(n => ({ caseId: c.caseId, body: e.target.value, key: n.caseId === c.caseId ? n.key : newPracticeKey() }))} /></label>
            <button type="submit" disabled={busy || !noteText.trim()}>Add note</button>
          </form>
        </section>
        <h4>History</h4>
        <ul>{detail!.events.map((ev, i) => <li key={ev.at + i}>{label(ev.action.toLowerCase())} → {stageLabel(ev.toStage)}{ev.evidenceType ? ` · ${label(ev.evidenceType.toLowerCase())}` : ''}{ev.reason ? ` · ${ev.reason}` : ''} · {ev.actorUid} · {new Date(ev.at).toLocaleString()}</li>)}</ul>
      </>}
    </div>}
  </section>;
}
