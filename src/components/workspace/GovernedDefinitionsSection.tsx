import React, { useCallback, useEffect, useState } from 'react';
import { taxEngineMessage, taxEngineService, type FormRule, type ReturnTemplate } from '../../services/taxEngineService';
import { useLatest, useNewest } from '../../utils/useLatest';

type Row = { id: string; name: string; scope: string; version: number; sourceId: string; status: FormRule['status']; parts: number };
type Action = 'submit' | 'approve' | 'reject';
interface Kind { heading: string; explanation: string; one: string; part: string; list: (year?: number) => Promise<Row[]>; definition: (id: string) => Promise<unknown>;
  draft: (definition: unknown) => Promise<unknown>; decide: (id: string, action: Action, note?: string) => Promise<unknown> }
const scope = (r: FormRule | ReturnTemplate) => `${r.jurisdictionCode} · ${r.returnFamily} · ${r.taxYear}`;
const KINDS: Record<'formRules' | 'returnTemplates', Kind> = {
  formRules: { heading: 'Form mapping rules', one: 'form mapping rule', part: 'lines', explanation: 'They say which approved conclusion fills which line of a form.',
    list: year => taxEngineService.formRules(year).then(items => items.map(r => ({ id: r.ruleId, name: `${r.formId} ${r.formVersion}`, scope: scope(r), version: r.version, sourceId: r.sourceId, status: r.status, parts: r.lines }))),
    definition: id => taxEngineService.formRule(id).then(r => r.definition), draft: taxEngineService.draftFormRule, decide: taxEngineService.decideFormRule },
  returnTemplates: { heading: 'Return templates', one: 'return template', part: 'forms', explanation: 'They say which forms belong to a return.',
    list: year => taxEngineService.returnTemplates(year).then(items => items.map(r => ({ id: r.templateRuleId, name: r.templateId, scope: scope(r), version: r.version, sourceId: r.sourceId, status: r.status, parts: r.forms }))),
    definition: id => taxEngineService.returnTemplate(id).then(r => r.definition), draft: taxEngineService.draftReturnTemplate, decide: taxEngineService.decideReturnTemplate },
};

/** Drafting, submission and independent approval of governed tax definitions. The server validates and decides everything. */
export function GovernedDefinitionsSection({ kind: name, year }: { kind: keyof typeof KINDS; year: string }) {
  const kind = KINDS[name];
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error'; rows: Row[]; message?: string }>({ status: 'loading', rows: [] });
  const [shown, setShown] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const latestList = useLatest(), latestShown = useLatest();
  const load = useCallback(() => {
    const wanted = latestList();
    kind.list(/^\d{4}$/.test(year) ? Number(year) : undefined).then(rows => { if (wanted()) setList({ status: 'ready', rows }); }).catch(e => { if (wanted()) setList({ status: 'error', rows: [], message: taxEngineMessage(e) }); });
  }, [kind, year, latestList]);
  const reload = useNewest(load);
  useEffect(() => { load(); }, [load]);
  const run = async (op: () => Promise<unknown>, text: string, after?: () => void) => {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ error: false, text }); after?.(); reload(); }
    catch (e) { setNotice({ error: true, text: taxEngineMessage(e) }); }
    finally { setBusy(false); }
  };
  let parsed: unknown = null;
  try { parsed = draft.trim() ? JSON.parse(draft) : null; } catch { parsed = null; }
  const valid = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  const toggle = (id: string) => {
    const wanted = latestShown();
    if (shown?.id === id) { setShown(null); return; }
    kind.definition(id).then(d => { if (wanted()) setShown({ id, text: JSON.stringify(d, null, 2) }); }).catch(e => { if (wanted()) setNotice({ error: true, text: taxEngineMessage(e) }); });
  };
  return <section aria-label={kind.heading}>
    <h3>{kind.heading}</h3>
    <p>{kind.explanation} Each version needs a verified source and the approval of another person.</p>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {list.status === 'loading' && <p role="status">Loading…</p>}
    {list.status === 'error' && <p role="alert">{list.message}</p>}
    {list.status === 'ready' && list.rows.length === 0 && <p role="status">None recorded{year ? ` for ${year}` : ''}.</p>}
    {list.rows.some(r => r.status === 'PENDING_REVIEW') && <label>Review note (required to reject, at least 10 characters)<input value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>}
    <ul>{list.rows.map(r => { const title = `${r.name} version ${r.version}`; return <li key={r.id}>{title} · {r.scope} · {r.parts} {kind.part} · source {r.sourceId} · {r.status.replaceAll('_', ' ').toLowerCase()}{' '}
      <button type="button" aria-expanded={shown?.id === r.id} aria-label={`${shown?.id === r.id ? 'Hide' : 'Show'} definition of ${title}`} onClick={() => toggle(r.id)}>{shown?.id === r.id ? 'Hide' : 'Show'} definition</button>
      {r.status === 'DRAFT' && <button type="button" disabled={busy} aria-label={`Submit ${title}`} onClick={() => run(() => kind.decide(r.id, 'submit'), 'Submitted for independent review.')}>Submit for review</button>}
      {r.status === 'PENDING_REVIEW' && <>
        <button type="button" disabled={busy} aria-label={`Approve ${title}`} onClick={() => run(() => kind.decide(r.id, 'approve', note.trim() || undefined), 'Approved.', () => setNote(''))}>Approve</button>
        <button type="button" disabled={busy || note.trim().length < 10} aria-label={`Reject ${title}`} onClick={() => run(() => kind.decide(r.id, 'reject', note.trim()), 'Rejected.', () => setNote(''))}>Reject</button></>}
      {shown?.id === r.id && <pre className="max-w-full overflow-x-auto" tabIndex={0} aria-label={`Definition of ${title}`}>{shown.text}</pre>}</li>; })}</ul>
    <details><summary>New {kind.one}</summary>
      <form aria-label={`New ${kind.one}`} onSubmit={e => { e.preventDefault(); if (valid) void run(() => kind.draft(parsed), 'Draft saved as a new version.', () => setDraft('')); }}>
        <label>Definition text (JSON)<textarea value={draft} rows={8} onChange={e => setDraft(e.target.value)} /></label>
        {draft.trim() && !valid && <p role="alert">This is not a valid JSON object.</p>}
        <button type="submit" disabled={busy || !valid}>Save draft</button>
      </form></details>
  </section>;
}
