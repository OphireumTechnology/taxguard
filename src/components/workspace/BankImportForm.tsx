import React, { useRef, useState } from 'react';
import { bookkeepingService, type ChartOfAccountItem } from '../../services/bookkeepingService';
import { parseBankRows } from '../../services/bankStatementRows';
import { ledgerMessage } from './LedgerControlsPanel';

/** Import of a bank export into one bank account. The server stores, marks possible duplicates and decides who may do it. */
export function BankImportForm({ clientId, taxYear, accounts, onImported }: { clientId: string; taxYear: number; accounts: ChartOfAccountItem[]; onImported: () => void }) {
  const [account, setAccount] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; lines: string[] } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const read = async (chosen?: File) => {
    if (!chosen) return;
    if (chosen.size > 1_000_000) { setNotice({ error: true, lines: ['The file is larger than 1 MB. Import it in parts.'] }); return; }
    setNotice(null); setText(await chosen.text());
  };
  const submit = async () => {
    if (busy) return;
    const { rows, errors } = parseBankRows(text);
    if (errors.length) { setNotice({ error: true, lines: ['Nothing was imported.', ...errors.slice(0, 10), ...(errors.length > 10 ? [`${errors.length - 10} more.`] : [])] }); return; }
    setBusy(true); setNotice(null);
    try {
      const r = await bookkeepingService.importBankTransactions(clientId, taxYear, account, rows);
      setNotice({ error: false, lines: [`${r.inserted} imported, ${r.skippedExisting} already present and skipped, ${r.possibleDuplicates} marked as possible duplicates.`] });
      setText(''); if (file.current) file.current.value = ''; onImported();
    } catch (e) { setNotice({ error: true, lines: [ledgerMessage(e)] }); } finally { setBusy(false); }
  };
  return <form aria-label="Import bank transactions" onSubmit={e => { e.preventDefault(); void submit(); }}>
    <h3>Import bank transactions</h3>
    <p>Use the bank's CSV export. The first line names the columns: Date, Description, Amount and, when the bank gives one, Reference. Money out is negative. Importing posts nothing to the ledger.</p>
    <label>Bank or card account<select required value={account} onChange={e => setAccount(e.target.value)}><option value="">Select an account</option>
      {accounts.filter(a => a.accountType === 'ASSET' || a.accountType === 'LIABILITY').map(a => <option key={a.id} value={a.id}>{a.accountNumber} {a.accountName}</option>)}</select></label>
    <label>CSV file<input ref={file} type="file" accept=".csv,text/csv,text/plain" onChange={e => { void read(e.target.files?.[0]); }} /></label>
    <label>Transactions to import<textarea rows={5} value={text} onChange={e => setText(e.target.value)} placeholder="Date,Description,Amount,Reference" /></label>
    <button type="submit" disabled={busy || !account || !text.trim()}>{busy ? 'Importing…' : 'Import transactions'}</button>
    {notice && <div role={notice.error ? 'alert' : 'status'}>{notice.lines.map((l, i) => <p key={i}>{l}</p>)}</div>}
  </form>;
}
