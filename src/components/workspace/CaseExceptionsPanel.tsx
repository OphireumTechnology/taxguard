import React, { useCallback, useEffect, useState } from 'react';
import { caseMessage, caseService, CaseRequestError, type CaseException } from '../../services/caseService';
import { newPracticeKey } from '../../services/practiceService';
import { notifyTaxEngineChange } from '../../services/taxEngineService';
import { useLatest } from '../../utils/useLatest';

/**
 * Open points of a case (proposal 20270101120000). While one is not closed, no return of the case can be approved.
 * The server decides who may close a point: the reviewer or a manager, never the person who wrote the answer.
 */
const KINDS: Record<string, string> = { MISSING_INFORMATION: 'Something is missing', CONTRADICTION: 'Two sources disagree', UNCLEAR_AMOUNT: 'An amount is unclear', OTHER: 'Something else' };
const STATUS = { OPEN: 'open', ANSWERED: 'answered, waits for the reviewer', CLOSED: 'closed' } as const;
const DONE = { ANSWERED: 'Answered', RETURNED: 'Sent back', CLOSED: 'Closed' } as const;
const EMPTY = { kind: 'MISSING_INFORMATION', summary: '' };

export function CaseExceptionList({ items, busy, notes, setNote, act }: { items: CaseException[]; busy: boolean; notes: Record<string, string>; setNote: (id: string, text: string) => void;
  act: (x: CaseException, action: 'answer' | 'return' | 'close') => void }) {
  if (!items.length) return <p>No open points are recorded for this case.</p>;
  const open = items.filter(x => x.status !== 'CLOSED').length;
  return <>
    <p>{open === 0 ? 'Every point is closed.' : `${open} of ${items.length} not closed. A return of this case cannot be approved until ${open === 1 ? 'it is' : 'they are'}.`}</p>
    <ul>{items.map(x => { const short = (notes[x.exceptionId] ?? '').trim().length < 5; return <li key={x.exceptionId} className="break-words">
      <p><strong>{KINDS[x.kind] ?? x.kind}</strong>: {x.summary} — {STATUS[x.status]}, opened by {x.openedBy}{x.documentId ? ` · document ${x.documentId} (version ${x.documentVersion})` : ''}</p>
      {x.history.length > 0 && <ol>{x.history.map((h, n) => <li key={n}>{DONE[h.action]} by {h.by}: {h.note}</li>)}</ol>}
      {x.status === 'ANSWERED' && !x.canClose && <p>The reviewer or a manager who did not write the answer decides.</p>}
      {(x.status === 'OPEN' || x.canClose) && <div role="group" aria-label={`Steps for ${x.summary}`}>
        <label>{x.status === 'OPEN' ? 'Answer' : 'Reason (recorded)'}<textarea maxLength={2000} value={notes[x.exceptionId] ?? ''} onChange={e => setNote(x.exceptionId, e.target.value)} /></label>
        {x.status === 'OPEN' ? <button type="button" disabled={busy || short} onClick={() => act(x, 'answer')}>Save answer</button>
          : <><button type="button" disabled={busy || short} onClick={() => act(x, 'close')}>Close point</button><button type="button" disabled={busy || short} onClick={() => act(x, 'return')}>Send back</button></>}
      </div>}
    </li>; })}</ul>
  </>;
}

export function CaseExceptionsPanel({ caseId }: { caseId: string }) {
  const [shown, setShown] = useState<{ items?: CaseException[]; error?: string; off?: boolean } | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  // One key for each new point: pressed twice, or sent again after a lost answer, it is stored once.
  const [key, setKey] = useState(newPracticeKey);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = useLatest();
  const load = useCallback(async () => {
    const wanted = ask();
    try { const items = await caseService.exceptions(caseId); if (wanted()) setShown({ items }); }
    catch (e) { if (wanted()) setShown({ error: caseMessage(e), off: e instanceof CaseRequestError && e.status === 503 }); }
  }, [ask, caseId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (op: () => Promise<unknown>, text: string, after: () => void) => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try { await op(); after(); setMessage({ error: false, text }); await load(); notifyTaxEngineChange(); }
    catch (e) {
      setMessage({ error: true, text: caseMessage(e) });
      if (e instanceof CaseRequestError && e.status === 409) { if (e.code === 'CASE_EXCEPTION_CONFLICT') setKey(newPracticeKey()); await load(); }
    } finally { setBusy(false); }
  };
  return <section aria-labelledby="case-exceptions-heading">
    <h4 id="case-exceptions-heading">Open points</h4>
    <p>What is missing or unclear in this case. Seen by the case team only. Every text stays readable.</p>
    {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {!shown ? <p role="status">Loading open points…</p> : shown.off ? <p role="status">Open points are not available in this environment.</p>
      : shown.error ? <p role="alert">{shown.error} <button type="button" onClick={() => void load()}>Try again</button></p> : <>
        <CaseExceptionList items={shown.items ?? []} busy={busy} notes={notes} setNote={(id, text) => setNotes(n => ({ ...n, [id]: text }))}
          act={(x, action) => void run(() => caseService.moveException(caseId, x, action, (notes[x.exceptionId] ?? '').trim()),
            action === 'answer' ? 'Answer saved. The reviewer decides on it.' : action === 'close' ? 'Point closed.' : 'Sent back for another answer.', () => setNotes(n => ({ ...n, [x.exceptionId]: '' })))} />
        <form aria-label="Add an open point" onSubmit={e => { e.preventDefault(); void run(() => caseService.openException(caseId, { kind: draft.kind, summary: draft.summary.trim() }, key), 'Point added.', () => { setDraft(EMPTY); setKey(newPracticeKey()); }); }}>
          <label>Kind<select value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value }))}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>What is missing or unclear, without taxpayer numbers<textarea required minLength={5} maxLength={1000} value={draft.summary} onChange={e => setDraft(d => ({ ...d, summary: e.target.value }))} /></label>
          <button type="submit" disabled={busy || draft.summary.trim().length < 5}>Add point</button>
        </form>
      </>}
  </section>;
}
