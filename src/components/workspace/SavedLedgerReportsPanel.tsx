import React, { useCallback, useEffect, useRef, useState } from 'react';
import { bookkeepingService, BookkeepingRequestError, type SavedLedgerReport, type SavedLedgerReportSummary } from '../../services/bookkeepingService';

const input = 'rounded-lg border border-slate-600 bg-[#06182B] px-2 py-1 text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-300';
const button = 'rounded-lg border border-slate-600 px-2 py-1 text-xs font-bold text-slate-200 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-50';
const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const problem = (error: unknown) => error instanceof BookkeepingRequestError && error.code === 'LEDGER_REPORT_INTEGRITY_FAILED'
  ? 'This version failed its integrity check and is not shown. Tell an administrator.' : 'The saved reports could not be loaded. Try again.';

/** Stored, numbered versions of the trial balance and statements of one client and tax year. A version never changes. */
export function SavedLedgerReportsPanel({ clientId, taxYear }: { clientId: string; taxYear: number }) {
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error' | 'unavailable'; items: SavedLedgerReportSummary[]; text?: string }>({ status: 'loading', items: [] });
  const [open, setOpen] = useState<SavedLedgerReport | null>(null);
  const [form, setForm] = useState({ asOf: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ role: 'status' | 'alert'; text: string } | null>(null);
  const scope = clientId + '|' + taxYear; const latest = useRef(scope); latest.current = scope;
  // The same unsaved request keeps its key, so a retry after a lost answer cannot store it twice.
  const pending = useRef<{ request: string; key: string } | null>(null);

  const load = useCallback(() => {
    const key = clientId + '|' + taxYear;
    bookkeepingService.listSavedReports(clientId, taxYear).then(r => { if (latest.current === key) setList({ status: 'ready', items: r.reports }); })
      .catch(error => { if (latest.current === key) setList({ status: error instanceof BookkeepingRequestError && error.status === 503 ? 'unavailable' : 'error', items: [], text: problem(error) }); });
  }, [clientId, taxYear]);
  useEffect(() => { setList({ status: 'loading', items: [] }); setOpen(null); setForm({ asOf: '', note: '' }); setMessage(null); setBusy(false); pending.current = null; load(); }, [load]);

  const save = async () => {
    const key = scope, request = JSON.stringify([scope, form]);
    if (pending.current?.request !== request) pending.current = { request, key: bookkeepingService.newIdempotencyKey() };
    setBusy(true); setMessage(null);
    try {
      const { report } = await bookkeepingService.saveReport(clientId, taxYear, { ...(form.asOf ? { asOf: form.asOf } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}) }, pending.current.key);
      if (latest.current !== key) return;
      pending.current = null; setOpen(report); setForm({ asOf: '', note: '' }); setMessage({ role: 'status', text: `Version ${report.version} was saved.` }); load();
    } catch { if (latest.current === key) setMessage({ role: 'alert', text: 'The report was not confirmed as saved. Try again; it will not be stored twice.' }); }
    finally { if (latest.current === key) setBusy(false); }
  };
  const view = async (id: string) => {
    const key = scope; setMessage(null);
    try { const { report } = await bookkeepingService.getSavedReport(clientId, taxYear, id); if (latest.current === key) setOpen(report); }
    catch (error) { if (latest.current === key) { setOpen(null); setMessage({ role: 'alert', text: problem(error) }); } }
  };
  const download = async (report: SavedLedgerReport) => {
    const key = scope; setBusy(true); setMessage(null);
    try {
      const { file } = await bookkeepingService.savedReportFile(clientId, taxYear, report.reportId);
      if (latest.current !== key) return;
      const url = URL.createObjectURL(new Blob([file.content], { type: file.mediaType + ';charset=utf-8' })), link = document.createElement('a');
      link.href = url; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ role: 'status', text: `Version ${report.version} was downloaded as ${file.name}.` });
    } catch (error) { if (latest.current === key) setMessage({ role: 'alert', text: problem(error).replace('The saved reports could not be loaded', 'The file could not be made') }); }
    finally { if (latest.current === key) setBusy(false); }
  };

  return <section aria-labelledby="saved-reports-heading" className="space-y-3 rounded-2xl border border-slate-700/60 bg-[#0D2745] p-4 text-xs text-slate-300">
    <h3 id="saved-reports-heading" className="font-mono font-bold uppercase tracking-wider text-slate-300">Saved reports</h3>
    {list.status === 'loading' && <p role="status">Loading saved reports…</p>}
    {list.status === 'error' && <p role="alert">{list.text}</p>}
    {list.status === 'unavailable' && <p role="status">Saved reports require the durable ledger store, which is not enabled in this environment.</p>}
    {list.status === 'ready' && <>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="flex flex-col">Report date (optional)<input type="date" className={input} min={`${taxYear}-01-01`} max={`${taxYear}-12-31`} value={form.asOf} onChange={e => setForm({ ...form, asOf: e.target.value })} /></label>
        <label className="flex flex-col">Note (optional)<input className={input} maxLength={500} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
        <button type="submit" className={button} disabled={busy}>{busy ? 'Saving…' : 'Save current report'}</button>
      </form>
      {list.items.length === 0 ? <p role="status">No report has been saved for {taxYear}.</p> : <div className="max-w-full overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">Saved report versions</caption>
        <thead><tr>{['Version', 'Up to', 'Saved', 'By', 'Note', 'View'].map(h => <th key={h} scope="col" className="p-1">{h}</th>)}</tr></thead>
        <tbody>{list.items.map(r => <tr key={r.reportId} className="border-t border-slate-800"><td className="p-1 font-mono">{r.version}</td><td className="p-1">{r.asOf}</td><td className="p-1">{new Date(r.createdAt).toLocaleString()}</td>
          <td className="p-1">{r.createdBy}</td><td className="p-1">{r.note ?? ''}</td>
          <td className="p-1">{r.intact ? <button type="button" className={button} aria-label={`View version ${r.version}`} onClick={() => void view(r.reportId)}>View</button> : 'Failed its integrity check'}</td></tr>)}</tbody></table></div>}
    </>}
    {message && <p role={message.role}>{message.text}</p>}
    {open && <div className="space-y-2 rounded-xl border border-slate-700 p-3">
      <h4 className="font-bold text-white">Version {open.version}, up to {open.asOf}</h4>
      <p>{open.postedEntries} posted entries. {open.waitingEntries > 0 ? `${open.waitingEntries} entries were waiting for review and are not included.` : 'No entries were waiting for review.'}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        {([['Revenue', open.statements.profitAndLoss.grossRevenue], ['Net income', open.statements.profitAndLoss.netIncome], ['Total assets', open.statements.balanceSheet.assets.totalAssets],
          ['Trial balance', open.trialBalance.isBalanced ? 'Balanced' : 'Not balanced']] as Array<[string, number | string]>).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd className="text-white">{typeof value === 'number' ? money(value) : value}</dd></div>)}
      </dl>
      <div className="max-w-full overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">Trial balance of version {open.version}</caption>
        <thead><tr>{['Account', 'Debit', 'Credit'].map(h => <th key={h} scope="col" className="p-1">{h}</th>)}</tr></thead>
        <tbody>{open.trialBalance.items.filter(i => i.endingDebit || i.endingCredit).map(i => <tr key={i.accountId} className="border-t border-slate-800"><td className="p-1">{i.accountNumber} · {i.accountName}</td>
          <td className="p-1">{i.endingDebit ? money(i.endingDebit) : ''}</td><td className="p-1">{i.endingCredit ? money(i.endingCredit) : ''}</td></tr>)}</tbody></table></div>
      {open.changes && <><h5 className="font-bold text-white">Changes since version {open.previousVersion}</h5>
        {open.changes.length === 0 ? <p>No balance changed.</p> : <ul>{open.changes.map(c => <li key={c.accountNumber}>{c.accountNumber} · {c.accountName}: {money(c.before)} to {money(c.after)}</li>)}</ul>}</>}
      <button type="button" className={button} disabled={busy} onClick={() => void download(open)}>Download version {open.version} (CSV)</button>
      <p className="break-all font-mono text-slate-400">Checksum {open.checksum}</p>
    </div>}
  </section>;
}
