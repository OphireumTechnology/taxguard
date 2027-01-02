import React, { useCallback, useEffect, useState } from 'react';
import { BookkeepingRequestError, bookkeepingService, type LedgerEvidence } from '../../services/bookkeepingService';
import { useLatest } from '../../utils/useLatest';
import { ledgerMessage } from './LedgerControlsPanel';

/**
 * Which entries of the year rest on a document. A link names one verified version and changes neither the entry nor an
 * amount. When the document is replaced later, the entry counts as unsupported until the new version is linked.
 */
const field = 'rounded-lg border border-slate-600 bg-[#06182B] px-2 py-1 text-xs text-white';
const button = 'rounded-lg border border-slate-600 px-2 py-1 text-xs font-bold text-slate-200 disabled:opacity-50';
const money = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function EntryEvidencePanel({ clientId, taxYear, refresh }: { clientId: string; taxYear: number; refresh?: unknown }) {
  const scope = clientId + '|' + taxYear;
  const [shown, setShown] = useState<{ scope: string; data?: LedgerEvidence; error?: string; off?: boolean } | null>(null);
  const [draft, setDraft] = useState<{ scope: string; id: string; kind: 'link' | 'remove'; document: string; text: string } | null>(null);
  const [notice, setNotice] = useState<{ scope: string; error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = useLatest();
  const load = useCallback(async () => {
    const wanted = ask();
    try { const data = await bookkeepingService.getEvidence(clientId, taxYear); if (wanted()) setShown({ scope, data }); }
    catch (e) { if (wanted()) setShown({ scope, off: e instanceof BookkeepingRequestError && e.status === 503, error: ledgerMessage(e) }); }
  }, [ask, clientId, taxYear, scope]);
  useEffect(() => { void load(); }, [load, refresh]);

  const view = shown?.scope === scope ? shown : null, form = draft?.scope === scope ? draft : null, data = view?.data;
  const act = async (work: () => Promise<unknown>, text: string) => {
    setBusy(true); setNotice(null);
    try { await work(); setDraft(null); setNotice({ scope, error: false, text }); await load(); }
    catch (e) { setNotice({ scope, error: true, text: ledgerMessage(e) }); }
    finally { setBusy(false); }
  };
  return <section aria-label="Documents behind the entries" className="space-y-2 text-xs">
    <h4 className="font-bold text-white">Documents behind the entries ({taxYear})</h4>
    {!view && <p role="status">Loading the documents…</p>}
    {view?.off && <p role="status">Linking documents is not available in this environment.</p>}
    {view?.error && !view.off && <p role="alert">{view.error} <button type="button" className="underline" onClick={() => void load()}>Try again</button></p>}
    {notice?.scope === scope && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-red-300' : 'text-emerald-300'}>{notice.text}</p>}
    {data && (data.total === 0 ? <p>No entry of this year needs a document.</p> : <>
      <p>{data.unsupported === 0 ? `Every entry (${data.total}) rests on a current document.` : `${data.unsupported} of ${data.total} entries (${money(data.unsupportedCents)}) have no current document.`}</p>
      {data.entries.length < data.total && <p>The first {data.entries.length} are listed, entries without a document first.</p>}
      <ul className="space-y-2">{data.entries.map(e => <li key={e.entryId} aria-label={`Documents of ${e.entryNumber}`} className="rounded-xl border border-slate-800 bg-[#06182B] p-2">
        <p><strong className="font-mono">{e.entryNumber}</strong> {e.postingDate} · {e.description} · {money(e.totalCents)} · {e.supported ? 'Supported' : 'No current document'}</p>
        {e.evidence.map(x => <div key={x.evidenceId}>
          <p>{x.fileName ?? 'Document outside your assignment'} (version {x.version}){x.note ? ` — ${x.note}` : ''}{!x.current && ' · Replaced or withdrawn since it was linked'}
            {x.canRemove && <button type="button" className="ml-2 underline" aria-label={`Remove ${x.fileName ?? 'document'} from ${e.entryNumber}`} onClick={() => setDraft({ scope, id: x.evidenceId, kind: 'remove', document: '', text: '' })}>Remove…</button>}</p>
          {form?.kind === 'remove' && form.id === x.evidenceId && <form className="flex flex-wrap items-end gap-2" onSubmit={ev => { ev.preventDefault(); void act(() => bookkeepingService.removeEvidence(clientId, taxYear, x.evidenceId, form.text), `The link of ${e.entryNumber} was removed.`); }}>
            <label>Why is it removed?<input required minLength={5} maxLength={500} className={field} value={form.text} onChange={ev => setDraft({ ...form, text: ev.target.value })} /></label>
            <button type="submit" className={button} disabled={busy}>Remove link</button><button type="button" className={button} onClick={() => setDraft(null)}>Cancel</button>
          </form>}
        </div>)}
        {form?.kind === 'link' && form.id === e.entryId ? <form className="flex flex-wrap items-end gap-2" onSubmit={ev => { ev.preventDefault(); void act(() => bookkeepingService.linkEvidence(clientId, taxYear, e.entryId, form.document, form.text), `A document was linked to ${e.entryNumber}.`); }}>
          <label>Verified document<select required className={field} value={form.document} onChange={ev => setDraft({ ...form, document: ev.target.value })}><option value="">Select</option>
            {data.documents.map(d => <option key={d.documentId} value={d.documentId}>{d.fileName ?? d.documentId} · {d.taxYear} · version {d.version}</option>)}</select></label>
          <label>Note (optional)<input maxLength={500} className={field} value={form.text} onChange={ev => setDraft({ ...form, text: ev.target.value })} /></label>
          <button type="submit" className={button} disabled={busy}>Link document</button><button type="button" className={button} onClick={() => setDraft(null)}>Cancel</button>
        </form> : <button type="button" className={button} disabled={data.documents.length === 0} aria-label={`Link a document to ${e.entryNumber}`} onClick={() => setDraft({ scope, id: e.entryId, kind: 'link', document: '', text: '' })}>Link a document…</button>}
      </li>)}</ul>
      {data.documents.length === 0 && <p>No verified document is available. Documents are verified under Document Review.</p>}
    </>)}
  </section>;
}
