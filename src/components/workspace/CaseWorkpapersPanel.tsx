import React, { useCallback, useEffect, useRef, useState } from 'react';
import { staleReason, taxEngineMessage, taxEngineService, type CaseEvidence, type CaseWorkpaper, type WorkpaperInput } from '../../services/taxEngineService';
import { LoadFailure } from '../common/LoadFailure';

/**
 * Work papers of the case (proposal 20261228090000): the preparer writes what was looked at, what was done and what follows;
 * the independent reviewer approves or returns it. A change is a new version. The server decides all of it, including who
 * may write and whether a source is out of date. A work paper changes no figure and no return.
 */
export type CaseRole = 'preparer' | 'reviewer' | 'manager';
const EMPTY: WorkpaperInput = { title: '', purpose: '', workDone: '', conclusion: '', sources: [] };
const STATE: Record<CaseWorkpaper['status'], string> = { DRAFT: 'Draft', SUBMITTED: 'Waits for review', APPROVED: 'Approved', RETURNED: 'Returned', SUPERSEDED: 'Older version' };
const outdated = (w: CaseWorkpaper) => w.status !== 'SUPERSEDED' && w.stale.length > 0;
const when = (v: string | null) => v ? new Date(v).toLocaleString() : '';

/** One paper with its sources and its older versions. It shows only what is stored. */
export function WorkpaperView({ paper: w, older, children }: { paper: CaseWorkpaper; older: CaseWorkpaper[]; children?: React.ReactNode }) {
  return <article aria-label={`Work paper ${w.number}: ${w.title}`} className="tg-conclusion">
    <h5>WP-{w.number} · {w.title} · version {w.version} · <strong data-workpaper-status>{outdated(w) ? 'Out of date' : STATE[w.status]}</strong></h5>
    <p>Written by {w.preparedBy}, {when(w.createdAt)}{w.reviewedBy ? ` · ${w.reviewOutcome === 'APPROVED' ? 'approved' : 'returned'} by ${w.reviewedBy}, ${when(w.reviewedAt)}` : ''}</p>
    {w.reviewNote && <p>Review note: {w.reviewNote}</p>}
    {outdated(w) && <p role="note">A source changed after this paper was written. It cannot be submitted or approved until a new version is made.</p>}
    <dl>
      <dt>Purpose</dt><dd className="whitespace-pre-wrap break-words">{w.purpose}</dd>
      <dt>Work done</dt><dd className="whitespace-pre-wrap break-words">{w.workDone}</dd>
      <dt>Conclusion</dt><dd className="whitespace-pre-wrap break-words">{w.conclusion}</dd>
      <dt>Sources</dt><dd>{w.sources.length === 0 ? 'No document is linked.' : <ul>{w.sources.map(s => { const old = w.stale.find(x => x.ref === s.ref);
        return <li key={s.ref} className="break-words">{s.fileName || s.documentId} (version {s.documentVersion}){s.fieldKey ? ` · ${s.fieldKey} = ${s.value ?? ''}` : ''}{old && <strong> · {staleReason(old.reason)}</strong>}</li>; })}</ul>}</dd>
    </dl>
    {children}
    {older.length > 0 && <details><summary>Older versions ({older.length})</summary>{older.map(o => <div key={o.workpaperId}>
      <p>Version {o.version} by {o.preparedBy}, {when(o.createdAt)}{o.reviewedBy ? ` · ${o.reviewOutcome === 'APPROVED' ? 'approved' : 'returned'} by ${o.reviewedBy}` : ' · not reviewed'}{o.reviewNote ? ` · ${o.reviewNote}` : ''}</p>
      <p className="whitespace-pre-wrap break-words">{o.conclusion}</p></div>)}</details>}
  </article>;
}

export function CaseWorkpapersPanel({ caseId, role }: { caseId: string; role: CaseRole }) {
  const [papers, setPapers] = useState<{ status: 'loading' | 'ready' | 'error'; items: CaseWorkpaper[]; message?: string }>({ status: 'loading', items: [] });
  const [evidence, setEvidence] = useState<{ failed: boolean; items: CaseEvidence[] }>({ failed: false, items: [] });
  const [draft, setDraft] = useState<WorkpaperInput>(EMPTY);
  const [revising, setRevising] = useState<CaseWorkpaper | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true), heading = useRef<HTMLHeadingElement>(null), title = useRef<HTMLInputElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(() => { setPapers(p => ({ ...p, status: 'loading' }));
    return taxEngineService.workpapers(caseId).then(items => { if (mounted.current) setPapers({ status: 'ready', items }); })
      .catch(e => { if (mounted.current) setPapers({ status: 'error', items: [], message: taxEngineMessage(e) }); }); }, [caseId]);
  const loadEvidence = useCallback(() => { if (role !== 'preparer') return;
    taxEngineService.caseEvidence(caseId).then(items => { if (mounted.current) setEvidence({ failed: false, items }); }).catch(() => { if (mounted.current) setEvidence({ failed: true, items: [] }); }); }, [caseId, role]);
  useEffect(() => { void load(); loadEvidence(); }, [load, loadEvidence]);

  const run = async (op: () => Promise<unknown>, success: string, after?: () => void) => {
    if (busy) return; setBusy(true); setNotice(null);
    try { await op(); if (!mounted.current) return; setNotice({ error: false, text: success }); after?.(); await load();
      // The button that was used is often gone now. Keyboard users stay in this part of the page.
      setTimeout(() => { if (mounted.current && (!document.activeElement || document.activeElement === document.body)) heading.current?.focus(); }, 0); }
    catch (e) { if (mounted.current) setNotice({ error: true, text: taxEngineMessage(e) }); }
    finally { if (mounted.current) setBusy(false); }
  };
  const set = (patch: Partial<WorkpaperInput>) => setDraft(d => ({ ...d, ...patch }));
  const clear = () => { setDraft(EMPTY); setRevising(null); };
  const change = (w: CaseWorkpaper) => { setRevising(w); setDraft({ title: w.title, purpose: w.purpose, workDone: w.workDone, conclusion: w.conclusion, sources: w.sources.map(s => s.ref) }); setTimeout(() => title.current?.focus(), 0); };
  const ready = draft.title.trim().length >= 3 && [draft.purpose, draft.workDone, draft.conclusion].every(v => v.trim().length >= 10);
  // A source of the older version that can no longer be used stays visible, so that it is taken out knowingly.
  const lost = draft.sources.filter(ref => !evidence.items.some(e => e.ref === ref));
  const newest = papers.items.filter(w => w.status !== 'SUPERSEDED');
  const noteOf = (w: CaseWorkpaper) => (notes[w.workpaperId] ?? '').trim();

  return <section aria-labelledby="case-workpapers-heading">
    <h4 id="case-workpapers-heading" ref={heading} tabIndex={-1}>Work papers</h4>
    <p>What was looked at, what was done and what follows from it. Another person reviews every paper. A change makes a new version. Never seen by the client, and never used as a figure of a return.</p>
    <div role="status" aria-label="Work paper result">{notice && !notice.error && <p>{notice.text}</p>}</div>
    {notice?.error && <p role="alert">{notice.text}</p>}
    {role === 'preparer' && <form aria-label={revising ? `New version of work paper ${revising.number}` : 'Write a work paper'} onSubmit={e => { e.preventDefault();
      void (revising ? run(() => taxEngineService.reviseWorkpaper(revising.workpaperId, draft), 'New version saved as a draft.', clear) : run(() => taxEngineService.createWorkpaper(caseId, draft), 'Work paper saved as a draft.', clear)); }}>
      <label>Title<input ref={title} required minLength={3} maxLength={200} value={draft.title} onChange={e => set({ title: e.target.value })} /></label>
      <label>Purpose<textarea required minLength={10} maxLength={2000} value={draft.purpose} onChange={e => set({ purpose: e.target.value })} /></label>
      <label>Work done<textarea required minLength={10} maxLength={20000} value={draft.workDone} onChange={e => set({ workDone: e.target.value })} /></label>
      <label>Conclusion of the paper<textarea required minLength={10} maxLength={8000} value={draft.conclusion} onChange={e => set({ conclusion: e.target.value })} /></label>
      {evidence.failed && <LoadFailure what="The reviewed documents" retry={loadEvidence} />}
      {(evidence.items.length > 0 || lost.length > 0) ? <fieldset><legend>Sources (reviewed documents and accepted values)</legend>
        {[...evidence.items.map(e => ({ ref: e.ref, text: `${e.fileName || e.documentId}${e.kind === 'EXTRACTION' ? ` · ${e.fieldKey} = ${e.value ?? ''}` : ''}` })), ...lost.map(ref => ({ ref, text: `${ref} (no longer usable)` }))].map(o =>
          <label key={o.ref}><input type="checkbox" checked={draft.sources.includes(o.ref)} onChange={e => set({ sources: e.target.checked ? [...draft.sources, o.ref] : draft.sources.filter(x => x !== o.ref) })} /> {o.text}</label>)}
      </fieldset> : !evidence.failed && <p>No reviewed document of this case can be linked yet.</p>}
      <p id="case-workpaper-hint">A title and at least 10 characters in each other field are needed.</p>
      <button type="submit" disabled={busy || !ready} aria-describedby="case-workpaper-hint">{revising ? 'Save new version' : 'Save work paper'}</button>
      {revising && <button type="button" disabled={busy} onClick={clear}>Cancel new version</button>}
    </form>}
    {papers.status === 'loading' && papers.items.length === 0 && <p role="status">Loading work papers…</p>}
    {papers.status === 'error' && <p role="alert">{papers.message} <button type="button" onClick={() => { void load(); }}>Retry</button></p>}
    {papers.status === 'ready' && papers.items.length === 0 && <p role="status">This case has no work papers yet.</p>}
    {newest.map(w => <WorkpaperView key={w.workpaperId} paper={w} older={papers.items.filter(o => o.number === w.number && o.status === 'SUPERSEDED')}>
      {role === 'preparer' && w.status !== 'SUBMITTED' && <div className="tg-conclusion-actions">
        {w.status === 'DRAFT' && <button type="button" disabled={busy || outdated(w)} onClick={() => run(() => taxEngineService.submitWorkpaper(w.workpaperId), 'Work paper sent for review.')}>Send WP-{w.number} for review</button>}
        <button type="button" disabled={busy} onClick={() => change(w)}>Change WP-{w.number}</button></div>}
      {role === 'reviewer' && w.status === 'SUBMITTED' && <form aria-label={`Review work paper ${w.number}`} onSubmit={e => e.preventDefault()}>
        <label>Review note<textarea maxLength={2000} aria-describedby={`workpaper-note-${w.workpaperId}`} value={notes[w.workpaperId] ?? ''} onChange={e => setNotes(n => ({ ...n, [w.workpaperId]: e.target.value }))} /></label>
        <button type="button" disabled={busy || outdated(w)} onClick={() => run(() => taxEngineService.reviewWorkpaper(w.workpaperId, 'approve', noteOf(w)), 'Work paper approved.')}>Approve WP-{w.number}</button>
        <button type="button" disabled={busy || noteOf(w).length < 10} aria-describedby={`workpaper-note-${w.workpaperId}`} onClick={() => run(() => taxEngineService.reviewWorkpaper(w.workpaperId, 'return', noteOf(w)), 'Work paper returned.')}>Return WP-{w.number}</button>
        <p id={`workpaper-note-${w.workpaperId}`}>Returning a paper needs a note of at least 10 characters.</p>
      </form>}
    </WorkpaperView>)}
  </section>;
}
