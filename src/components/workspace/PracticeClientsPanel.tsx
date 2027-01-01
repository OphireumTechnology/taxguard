import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CLIENT_TYPES, DEADLINE_AUTHORITIES, DEADLINE_CATEGORIES, ENGAGEMENT_TRANSITIONS, newPracticeKey, practiceMessage, practiceService, type PracticeClientDetail, type PracticeClientRow } from '../../services/practiceService';

import { ConversationPanel } from '../communications/ConversationPanel';
import { LegalMattersPanel } from '../legal/LegalMattersPanel';
import {StaffCollectionRequestsPanel} from '../collection/StaffCollectionRequestsPanel';
import { useLatest } from '../../utils/useLatest';

const ROLES = ['preparer', 'reviewer', 'bookkeeper', 'case_owner'];
const TYPES = ['tax_preparation', 'bookkeeping', 'tax_planning', 'advisory', 'representation', 'payroll'];
const blankEngagement = { title: '', type: 'tax_preparation', taxYear: String(new Date().getFullYear() - 1) };
const blankTeam = { engagementId: '', taxYear: '', role: 'preparer', userId: '', reason: '' };
const blankTask = { title: '', assignedUserId: '', dueDate: '' };
const blankDeadline = { title: '', category: 'internal_prep', dueDate: '', authorityType: 'INTERNAL', sourceCitation: '', taxYear: '' };
const label = (v: string) => v.replace(/_/g, ' ');

/** Client directory and engagement lifecycle. The server and database enforce every rule shown here. */
export function PracticeClientsPanel() {
  const [filter, setFilter] = useState({ q: '', status: 'active' });
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error'; items: PracticeClientRow[]; next: string | null; message?: string }>({ status: 'loading', items: [], next: null });
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; data?: PracticeClientDetail; message?: string }>({ status: 'idle' });
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [engagementForm, setEngagementForm] = useState(blankEngagement);
  const [teamForm, setTeamForm] = useState(blankTeam);
  const [ending, setEnding] = useState<{ assignmentId: string; reason: string } | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [taskForm, setTaskForm] = useState(blankTask);
  const [reassign, setReassign] = useState<{ taskId: string; userId: string; reason: string } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [yearForms, setYearForms] = useState<Record<string, string>>({});
  const [deadlineForm, setDeadlineForm] = useState(blankDeadline);
  const [deadlineReason, setDeadlineReason] = useState('');
  const keys = useRef<Record<string, string>>({});
  const keyFor = (action: string) => (keys.current[action] ??= newPracticeKey());
  const selectedRef = useRef(selected); selectedRef.current = selected;

  const latestList = useLatest();
  const loadList = useCallback((cursor?: string) => {
    const wanted = latestList(); // a slow answer to an earlier search never replaces, or is added to, the newest one
    setList(l => ({ ...l, status: 'loading' }));
    practiceService.listClients({ ...filter, ...(cursor ? { cursor } : {}) })
      .then(r => { if (wanted()) setList(l => ({ status: 'ready', items: cursor ? [...l.items, ...r.items] : r.items, next: r.nextCursor })); })
      .catch(e => { if (wanted()) setList({ status: 'error', items: [], next: null, message: practiceMessage(e) }); });
  }, [filter, latestList]);
  useEffect(() => { loadList(); }, [loadList]);
  const loadDetail = useCallback((clientId: string) => {
    setDetail({ status: 'loading' });
    practiceService.clientDetail(clientId).then(data => { if (selectedRef.current === clientId) setDetail({ status: 'ready', data }); })
      .catch(e => { if (selectedRef.current === clientId) setDetail({ status: 'error', message: practiceMessage(e) }); });
  }, []);
  useEffect(() => { if (selected) loadDetail(selected); }, [selected, loadDetail]);

  const openClient = (clientId: string) => {
    setNotice(null);
    if (clientId === selectedRef.current) return;
    // Nothing written for one client, a note, a task, a reason, may be saved for the next one.
    setEngagementForm(blankEngagement); setTeamForm(blankTeam); setEnding(null); setNoteBody(''); setTaskForm(blankTask); setReassign(null);
    setStatusReason(''); setYearForms({}); setDeadlineForm(blankDeadline); setDeadlineReason(''); keys.current = {};
    setSelected(clientId);
  };
  const run = async (action: string, op: () => Promise<unknown>, success: string) => {
    if (busy || !selected) return false;
    const client = selected, forms = keys.current;
    setBusy(true); setNotice(null);
    try { await op(); delete forms[action]; if (selectedRef.current !== client) return false; setNotice({ error: false, text: success }); loadDetail(client); return true; }
    catch (e) {
      // An earlier attempt, whose answer was lost, was saved with other values: show it, and let the next entry be a new one.
      const recorded = (e as { code?: string })?.code === 'PRACTICE_IDEMPOTENCY_CONFLICT';
      if (recorded) delete forms[action];
      if (selectedRef.current === client) { setNotice({ error: true, text: practiceMessage(e) }); if (recorded) loadDetail(client); }
      return false;
    }
    finally { setBusy(false); }
  };
  const d = detail.data;
  return <section aria-labelledby="practice-clients-heading" className="tg-manager-card">
    <h2 id="practice-clients-heading">Clients &amp; Engagements</h2>
    <form className="tg-manager-controls" onSubmit={e => { e.preventDefault(); loadList(); }}>
      <label>Search clients<input value={filter.q} maxLength={100} onChange={e => setFilter({ ...filter, q: e.target.value })} /></label>
      <label>Status<select value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })}><option value="active">Active</option><option value="archived">Archived</option><option value="">All</option></select></label>
      <button type="submit">Search</button>
    </form>
    {list.status === 'loading' && <p role="status">Loading clients…</p>}
    {list.status === 'error' && <p role="alert">{list.message}</p>}
    {list.status === 'ready' && list.items.length === 0 && <p role="status">No clients match, or none are assigned to you.</p>}
    {list.items.length > 0 && <div className="tg-manager-scroll max-w-full overflow-x-auto"><table><caption className="sr-only">Authorized clients</caption>
      <thead><tr>{['Client', 'Type', 'Status', 'Open engagements', 'Team', 'Open tasks', 'Next deadline'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{list.items.map(c => <tr key={c.clientId}><td><button type="button" aria-pressed={selected === c.clientId} onClick={() => openClient(c.clientId)}>{c.name || c.clientId}</button><small>{c.clientId}</small></td>
        <td>{label(c.clientType)}</td><td>{c.status}</td><td>{c.engagements}</td><td>{c.team.map(t => `${label(t.role)}: ${t.userId}`).join(', ') || 'Unassigned'}</td><td>{c.openTasks}</td>
        <td>{c.nextDeadline ? c.nextDeadline.slice(0, 10) : 'None recorded'}</td></tr>)}</tbody></table></div>}
    {list.next && <button type="button" onClick={() => loadList(list.next!)}>Load more clients</button>}

    {selected && <div aria-live="polite">
      {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {detail.status === 'loading' && <p role="status">Loading client…</p>}
      {detail.status === 'error' && <p role="alert">{detail.message}</p>}
      {d && detail.status === 'ready' && <>
        <h3>{d.client.name || d.client.clientId} <small>({label(d.client.clientType)}, {d.client.status})</small></h3>
        <form key={d.client.clientId + d.client.clientType} aria-label="Client type" onSubmit={e => { e.preventDefault(); const type = String(new FormData(e.currentTarget).get('clientType')); void run('client-type', () => practiceService.setClientType(d.client.clientId, type), 'Client type saved.'); }}>
          <label>Client type<select name="clientType" defaultValue={d.client.clientType}>{CLIENT_TYPES.map(t => <option key={t} value={t}>{label(t)}</option>)}</select></label>
          <button type="submit" disabled={busy}>Save client type</button>
        </form>
        <h4>Engagements</h4>
        <StaffCollectionRequestsPanel key={selected} clientId={selected} engagements={d.engagements}/>
        {d.engagements.length === 0 && <p>No engagements yet.</p>}
        <ul>{d.engagements.map(e => <li key={e.engagementId}><strong>{e.title}</strong> · {label(e.type)} · {e.status} · tax years {e.taxYears.map(y => y.taxYear).join(', ')}
          {(ENGAGEMENT_TRANSITIONS[e.status] || []).map(next => <button key={next} type="button" disabled={busy}
            onClick={() => run('eng-status', () => practiceService.setEngagementStatus(d.client.clientId, e.engagementId, next, e.version, statusReason || undefined), `Engagement set to ${label(next)}.`)}>Set {label(next)}</button>)}
          {e.status in ENGAGEMENT_TRANSITIONS && <form aria-label={`Add tax year to ${e.title}`} onSubmit={ev => { ev.preventDefault();
              void run('tax-year', () => practiceService.addTaxYear(d.client.clientId, e.engagementId, Number(yearForms[e.engagementId])), 'Tax year added.')
                .then(ok => { if (ok) setYearForms(f => ({ ...f, [e.engagementId]: '' })); }); }}>
            <label>Add tax year<input type="number" min={2000} max={2100} value={yearForms[e.engagementId] ?? ''} onChange={ev => setYearForms(f => ({ ...f, [e.engagementId]: ev.target.value }))} /></label>
            <button type="submit" disabled={busy || !/^\d{4}$/.test(yearForms[e.engagementId] ?? '')}>Add year</button></form>}</li>)}</ul>
        <label>Reason for hold, cancellation or archive (recorded)<input value={statusReason} maxLength={500} onChange={e => setStatusReason(e.target.value)} /></label>
        <form onSubmit={e => { e.preventDefault(); void run('engagement', () => practiceService.createEngagement(d.client.clientId, { title: engagementForm.title, type: engagementForm.type,
            taxYears: [Number(engagementForm.taxYear)] }, keyFor('engagement')), 'Engagement created as draft.'); }}>
          <h4>New engagement</h4>
          <label>Title<input required minLength={3} maxLength={255} value={engagementForm.title} onChange={e => setEngagementForm({ ...engagementForm, title: e.target.value })} /></label>
          <label>Type<select value={engagementForm.type} onChange={e => setEngagementForm({ ...engagementForm, type: e.target.value })}>{TYPES.map(t => <option key={t} value={t}>{label(t)}</option>)}</select></label>
          <label>Tax year<input type="number" min={2000} max={2100} required value={engagementForm.taxYear} onChange={e => setEngagementForm({ ...engagementForm, taxYear: e.target.value })} /></label>
          <button type="submit" disabled={busy}>Create engagement</button>
        </form>
        <h4>Team</h4>
        <ul>{d.team.map(t => <li key={t.assignmentId}>{label(t.role)}: {t.userId} · {t.engagementId} / {t.taxYear}{' '}
          {ending?.assignmentId !== t.assignmentId ? <button type="button" disabled={busy} aria-label={`End assignment of ${t.userId} as ${label(t.role)}`} onClick={() => setEnding({ assignmentId: t.assignmentId, reason: '' })}>End assignment</button>
            : <form aria-label={`End assignment of ${t.userId}`} onSubmit={e => { e.preventDefault(); void run('unassign', () => practiceService.unassign(d.client.clientId, t.assignmentId, ending.reason.trim()), 'Assignment ended.').then(ok => { if (ok) setEnding(null); }); }}>
              <label>Reason for ending (recorded)<input autoFocus required minLength={5} maxLength={500} value={ending.reason} onChange={e => setEnding({ ...ending, reason: e.target.value })} /></label>
              <button type="submit" disabled={busy}>Confirm end</button><button type="button" onClick={() => setEnding(null)}>Cancel</button></form>}</li>)}</ul>
        {d.team.length === 0 && <p>No active assignments.</p>}
        <form onSubmit={e => { e.preventDefault(); void run('assign', () => practiceService.assign(d.client.clientId, teamForm.engagementId, { taxYear: Number(teamForm.taxYear), role: teamForm.role,
            userId: teamForm.userId.trim(), reason: teamForm.reason }, keyFor('assign')), 'Team assignment recorded.'); }}>
          <label>Engagement<select required value={teamForm.engagementId} onChange={e => setTeamForm({ ...teamForm, engagementId: e.target.value, taxYear: String(d.engagements.find(x => x.engagementId === e.target.value)?.taxYears[0]?.taxYear ?? '') })}>
            <option value="">Select</option>{d.engagements.filter(e => e.status in ENGAGEMENT_TRANSITIONS).map(e => <option key={e.engagementId} value={e.engagementId}>{e.title}</option>)}</select></label>
          <label>Tax year<input type="number" required value={teamForm.taxYear} onChange={e => setTeamForm({ ...teamForm, taxYear: e.target.value })} /></label>
          <label>Role<select value={teamForm.role} onChange={e => setTeamForm({ ...teamForm, role: e.target.value })}>{ROLES.map(r => <option key={r} value={r}>{label(r)}</option>)}</select></label>
          <label>Staff identifier<input required maxLength={128} value={teamForm.userId} onChange={e => setTeamForm({ ...teamForm, userId: e.target.value })} /></label>
          <label>Reason (recorded)<input required minLength={5} maxLength={500} value={teamForm.reason} onChange={e => setTeamForm({ ...teamForm, reason: e.target.value })} /></label>
          <button type="submit" disabled={busy}>Assign</button>
        </form>
        <h4>Tasks</h4>
        <ul>{d.tasks.map(t => <li key={t.taskId}>{t.title} · {t.status} · {t.assignedUserId || 'unassigned'}{t.dueDate ? ` · due ${t.dueDate.slice(0, 10)}` : ''}
          {!['COMPLETED', 'CANCELLED'].includes(t.status) && <button type="button" disabled={busy} onClick={() => run('task-status', () => practiceService.setTaskStatus(d.client.clientId, t.taskId, 'COMPLETED', t.version), 'Task completed.')}>Mark complete</button>}
          {!['COMPLETED', 'CANCELLED'].includes(t.status) && reassign?.taskId !== t.taskId && <button type="button" disabled={busy}
            onClick={() => setReassign({ taskId: t.taskId, userId: t.assignedUserId ?? '', reason: '' })}>Reassign</button>}
          {reassign?.taskId === t.taskId && <form aria-label={`Reassign ${t.title}`} onSubmit={e => { e.preventDefault();
            void run('task-reassign', () => practiceService.reassignTask(d.client.clientId, t.taskId, reassign.userId || null, t.version, reassign.reason.trim() || undefined),
              reassign.userId ? `Task reassigned to ${reassign.userId}.` : 'Task unassigned.').then(ok => { if (ok) setReassign(null); }); }}>
            <label>New assignee<select value={reassign.userId} onChange={e => setReassign({ ...reassign, userId: e.target.value })}>
              <option value="">Unassigned</option>
              {[...new Set([...d.team.map(m => m.userId), ...(t.assignedUserId ? [t.assignedUserId] : [])])].sort().map(u => <option key={u} value={u}>{u}</option>)}
            </select></label>
            <label>Reason (optional)<input maxLength={500} value={reassign.reason} onChange={e => setReassign({ ...reassign, reason: e.target.value })} /></label>
            <button type="submit" disabled={busy || reassign.userId === (t.assignedUserId ?? '')}>Save assignee</button>
            <button type="button" onClick={() => setReassign(null)}>Cancel</button>
          </form>}</li>)}</ul>
        <form onSubmit={e => { e.preventDefault(); void run('task', () => practiceService.createTask(d.client.clientId, { title: taskForm.title, assignedUserId: taskForm.assignedUserId || undefined,
            dueDate: taskForm.dueDate ? new Date(taskForm.dueDate + 'T00:00:00Z').toISOString() : undefined }, keyFor('task')), 'Task created.')
          .then(ok => { if (ok) setTaskForm({ title: '', assignedUserId: '', dueDate: '' }); }); }}>
          <label>Task<input required minLength={3} maxLength={255} value={taskForm.title} onChange={e => setTaskForm({ ...taskForm, title: e.target.value })} /></label>
          <label>Assignee<input maxLength={128} value={taskForm.assignedUserId} onChange={e => setTaskForm({ ...taskForm, assignedUserId: e.target.value })} /></label>
          <label>Due<input type="date" value={taskForm.dueDate} onChange={e => setTaskForm({ ...taskForm, dueDate: e.target.value })} /></label>
          <button type="submit" disabled={busy}>Add task</button>
        </form>
        <h4>Deadlines</h4>
        {d.deadlines.length === 0 && <p>No deadlines recorded.</p>}
        {d.deadlines.length > 0 && <table><caption className="sr-only">Client deadlines</caption>
          <thead><tr>{['Deadline', 'Due', 'Authority', 'Tax year', 'Status', 'Resolve'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{d.deadlines.map(dl => <tr key={dl.deadlineId}><td>{dl.title}<small> · {label(dl.category)}</small></td><td>{dl.dueDate.slice(0, 10)}</td>
            <td>{label(dl.authorityType.toLowerCase())}{dl.provenance?.sourceCitation ? ` · ${dl.provenance.sourceCitation}` : ''}</td><td>{dl.taxYear ?? ''}</td><td>{dl.status}</td>
            <td>{['PENDING', 'OVERDUE'].includes(dl.status) && <>
              <button type="button" disabled={busy} onClick={() => run('deadline-met', () => practiceService.resolveDeadline(d.client.clientId, dl.deadlineId, 'MET', deadlineReason || undefined), 'Deadline marked met.')}>Mark met</button>
              {dl.authorityType !== 'STATUTORY' && <button type="button" disabled={busy || deadlineReason.trim().length < 5}
                onClick={() => run('deadline-waive', () => practiceService.resolveDeadline(d.client.clientId, dl.deadlineId, 'WAIVED', deadlineReason), 'Deadline waived.')}>Waive</button>}
            </>}</td></tr>)}</tbody></table>}
        <label>Reason for waiving a deadline (recorded; managers only)<input value={deadlineReason} maxLength={500} onChange={e => setDeadlineReason(e.target.value)} /></label>
        <form aria-label="Add a deadline" onSubmit={e => { e.preventDefault(); void run('deadline', () => practiceService.addDeadline(d.client.clientId, {
            title: deadlineForm.title.trim(), category: deadlineForm.category, dueDate: new Date(deadlineForm.dueDate + 'T00:00:00Z').toISOString(), authorityType: deadlineForm.authorityType,
            ...(deadlineForm.sourceCitation.trim() ? { sourceCitation: deadlineForm.sourceCitation.trim() } : {}), ...(deadlineForm.taxYear ? { taxYear: Number(deadlineForm.taxYear) } : {}) },
            keyFor('deadline')), 'Deadline recorded.').then(ok => { if (ok) setDeadlineForm(blankDeadline); }); }}>
          <label>Deadline<input required minLength={3} maxLength={255} value={deadlineForm.title} onChange={e => setDeadlineForm({ ...deadlineForm, title: e.target.value })} /></label>
          <label>Category<select value={deadlineForm.category} onChange={e => setDeadlineForm({ ...deadlineForm, category: e.target.value })}>{DEADLINE_CATEGORIES.map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Due date<input type="date" required value={deadlineForm.dueDate} onChange={e => setDeadlineForm({ ...deadlineForm, dueDate: e.target.value })} /></label>
          <label>Authority<select value={deadlineForm.authorityType} onChange={e => setDeadlineForm({ ...deadlineForm, authorityType: e.target.value })}>{DEADLINE_AUTHORITIES.map(x => <option key={x} value={x}>{label(x.toLowerCase())}</option>)}</select></label>
          <label>Source citation{deadlineForm.authorityType === 'STATUTORY' ? ' (required for a statutory deadline)' : ' (optional)'}<input maxLength={300} value={deadlineForm.sourceCitation} onChange={e => setDeadlineForm({ ...deadlineForm, sourceCitation: e.target.value })} /></label>
          <label>Tax year (optional)<input type="number" min={2000} max={2100} value={deadlineForm.taxYear} onChange={e => setDeadlineForm({ ...deadlineForm, taxYear: e.target.value })} /></label>
          <button type="submit" disabled={busy || !deadlineForm.dueDate || (deadlineForm.authorityType === 'STATUTORY' && deadlineForm.sourceCitation.trim().length < 5)}>Add deadline</button>
        </form>
        <h4>Notes</h4>
        <form onSubmit={e => { e.preventDefault(); void run('note', () => practiceService.addNote(d.client.clientId, noteBody, keyFor('note')), 'Note added.').then(ok => { if (ok) setNoteBody(''); }); }}>
          <label>Internal note (staff only, cannot be edited)<textarea required maxLength={4000} value={noteBody} onChange={e => setNoteBody(e.target.value)} /></label>
          <button type="submit" disabled={busy || !noteBody.trim()}>Add note</button>
        </form>
        <ul>{d.notes.map(n => <li key={n.noteId}>{n.body}<small> — {n.authorUid} ({n.authorRole}), {new Date(n.createdAt).toLocaleString()}</small></li>)}</ul>
        <ConversationPanel key={d.client.clientId} clientId={d.client.clientId} mode="staff" canArchive />
        <LegalMattersPanel key={'legal-' + d.client.clientId} clientId={d.client.clientId} />
        <h4>Client status</h4>
        <button type="button" disabled={busy || statusReason.trim().length < 5} onClick={() => run('client-status', () => practiceService.setClientStatus(d.client.clientId,
          d.client.status === 'archived' ? 'active' : 'archived', statusReason), d.client.status === 'archived' ? 'Client reactivated.' : 'Client archived.')}>
          {d.client.status === 'archived' ? 'Reactivate client' : 'Archive client'}</button>
        <h4>Activity</h4>
        <ul>{d.activity.slice(0, 20).map((a, i) => <li key={a.at + i}>{label(a.action.toLowerCase())} · {a.actorUid} · {new Date(a.at).toLocaleString()}</li>)}</ul>
      </>}
    </div>}
  </section>;
}
