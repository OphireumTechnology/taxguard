import React, { useCallback, useEffect, useRef, useState } from 'react';
import { bookkeepingService, type ChartOfAccountItem } from '../../services/bookkeepingService';
import { ledgerMessage } from './LedgerControlsPanel';

const SUBTYPES: Record<string, string[]> = {
  ASSET: ['CASH_AND_EQUIVALENTS', 'ACCOUNTS_RECEIVABLE', 'INVENTORY', 'PREPAID_EXPENSES', 'FIXED_ASSETS', 'ACCUMULATED_DEPRECIATION', 'OTHER_CURRENT_ASSETS', 'OTHER_NON_CURRENT_ASSETS'],
  LIABILITY: ['ACCOUNTS_PAYABLE', 'CREDIT_CARD', 'CURRENT_LIABILITIES', 'PAYROLL_LIABILITIES', 'LONG_TERM_LIABILITIES'],
  EQUITY: ['OWNERS_CAPITAL', 'OWNERS_DISTRIBUTION', 'RETAINED_EARNINGS'], REVENUE: ['OPERATING_REVENUE', 'SERVICE_REVENUE'], COGS: ['COST_OF_GOODS_SOLD'],
  EXPENSE: ['PAYROLL_EXPENSES', 'RENT_EXPENSES', 'UTILITIES_EXPENSES', 'ADVERTISING_EXPENSES', 'TRAVEL_MEALS_EXPENSES', 'PROFESSIONAL_LEGAL_EXPENSES', 'DEPRECIATION_EXPENSE', 'INSURANCE_EXPENSES', 'OFFICE_SUPPLIES',
    'INTEREST_EXPENSE', 'TAX_EXPENSE', 'OTHER_OPERATING_EXPENSE'],
  OTHER_INCOME: ['INTEREST_INCOME'], OTHER_EXPENSE: ['OTHER_OPERATING_EXPENSE'],
};
const words = (v: string) => v.replace(/_/g, ' ').toLowerCase();
const EMPTY = { accountNumber: '', accountName: '', accountType: '', accountSubtype: '' };
const input = 'rounded-lg border border-slate-600 bg-[#06182B] px-2 py-1 text-xs text-white';
const button = 'rounded-lg border border-slate-600 px-2 py-1 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50';

/** The client's accounts: add one, or close and reopen it. A closed account keeps its history and takes no new entries. */
export function ChartOfAccountsSection({ clientId, taxYear, onChanged }: { clientId: string; taxYear: number; onChanged: () => void }) {
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error'; items: ChartOfAccountItem[]; message?: string }>({ status: 'loading', items: [] });
  const [form, setForm] = useState(EMPTY);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    bookkeepingService.getChartOfAccounts(clientId, taxYear).then(r => { if (asked.current === mine) setList({ status: 'ready', items: r.accounts }); })
      .catch(e => { if (asked.current === mine) setList({ status: 'error', items: [], message: ledgerMessage(e) }); });
  }, [clientId, taxYear]);
  useEffect(() => { load(); return () => { asked.current++; }; }, [load]);
  const run = async (op: () => Promise<unknown>, text: string) => {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ error: false, text }); setForm(EMPTY); load(); onChanged(); } catch (e) { setNotice({ error: true, text: ledgerMessage(e) }); } finally { setBusy(false); }
  };
  return <details><summary className="cursor-pointer font-bold text-white">Chart of accounts</summary>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {list.status === 'loading' && <p role="status">Loading accounts…</p>}
    {list.status === 'error' && <p role="alert">{list.message}</p>}
    {list.status === 'ready' && list.items.length === 0 && <p>No accounts yet.</p>}
    {list.items.length > 0 && <div className="max-w-full overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">Accounts of this client</caption>
      <thead><tr>{['Number', 'Name', 'Type', 'Status', 'Change'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{list.items.map(a => <tr key={a.id}><td>{a.accountNumber}</td><td>{a.accountName}</td><td>{words(a.accountType)}</td><td>{a.isActive ? 'open' : 'closed'}</td>
        <td><button type="button" className={button} disabled={busy} aria-label={`${a.isActive ? 'Close' : 'Reopen'} account ${a.accountNumber}`}
          onClick={() => run(() => bookkeepingService.setAccountActive(clientId, taxYear, a.id, !a.isActive), a.isActive ? 'Account closed.' : 'Account reopened.')}>{a.isActive ? 'Close' : 'Reopen'}</button></td></tr>)}</tbody></table></div>}
    <form aria-label="Add an account" className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void run(() => bookkeepingService.addAccount(clientId, taxYear, form), 'Account added.'); }}>
      <label className="flex flex-col">Account number<input className={input} required pattern="[0-9A-Za-z.\-]{1,16}" title="1 to 16 letters, digits, dots or hyphens" value={form.accountNumber} onChange={e => setForm({ ...form, accountNumber: e.target.value })} /></label>
      <label className="flex flex-col">Account name<input className={input} required maxLength={160} value={form.accountName} onChange={e => setForm({ ...form, accountName: e.target.value })} /></label>
      <label className="flex flex-col">Account type<select className={input} required value={form.accountType} onChange={e => setForm({ ...form, accountType: e.target.value, accountSubtype: '' })}><option value="">Select</option>
        {Object.keys(SUBTYPES).map(t => <option key={t} value={t}>{words(t)}</option>)}</select></label>
      <label className="flex flex-col">Account group<select className={input} required value={form.accountSubtype} onChange={e => setForm({ ...form, accountSubtype: e.target.value })}><option value="">Select</option>
        {(SUBTYPES[form.accountType] ?? []).map(t => <option key={t} value={t}>{words(t)}</option>)}</select></label>
      <button type="submit" className={button} disabled={busy}>Add account</button>
    </form>
  </details>;
}
