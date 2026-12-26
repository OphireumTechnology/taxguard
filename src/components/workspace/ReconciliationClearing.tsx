import React, { useCallback, useEffect, useRef, useState } from 'react';
import { bookkeepingService, type BankTransactionItem, type LedgerWorkQueue } from '../../services/bookkeepingService';
import { ledgerMessage } from './LedgerControlsPanel';

type Open = LedgerWorkQueue['openReconciliations'][number];
/** Transactions that may be ticked off on a statement: this account's, up to the statement end, not cleared on another statement. */
export function clearable(items: BankTransactionItem[], r: Pick<Open, 'accountId' | 'statementEnd' | 'clearedTransactionIds'>): BankTransactionItem[] {
  return items.filter(t => t.accountId === r.accountId && t.transactionDate <= r.statementEnd && (t.reconciliationStatus !== 'CLEARED' || r.clearedTransactionIds.includes(t.id)))
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || a.id.localeCompare(b.id));
}
/** Ticking the bank transactions that appear on a statement. The server recomputes the variance after every change. */
export function ReconciliationClearing({ clientId, taxYear, reconciliation: r, busy, onSet }: { clientId: string; taxYear: number; reconciliation: Open; busy: boolean;
  onSet: (transactionId: string, cleared: boolean) => void }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; items: BankTransactionItem[]; message?: string }>({ status: 'loading', items: [] });
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    bookkeepingService.listBankTransactions(clientId, taxYear, r.accountId).then(d => { if (asked.current === mine) setState({ status: 'ready', items: d.transactions }); })
      .catch(e => { if (asked.current === mine) setState({ status: 'error', items: [], message: ledgerMessage(e) }); });
  }, [clientId, taxYear, r.accountId]);
  // clearedCount: after a change the server also says which transactions belong to a statement.
  useEffect(() => { load(); return () => { asked.current++; }; }, [load, r.clearedCount]);
  const rows = clearable(state.items, r);
  return <fieldset disabled={busy}><legend>Transactions on this statement</legend>
    {state.status === 'loading' && <p role="status">Loading transactions…</p>}
    {state.status === 'error' && <p role="alert">{state.message}</p>}
    {state.status === 'ready' && (rows.length === 0 ? <p>No bank transaction of this account is dated up to {r.statementEnd}.</p>
      : <ul>{rows.map(t => <li key={t.id}><label><input type="checkbox" checked={r.clearedTransactionIds.includes(t.id)} onChange={e => onSet(t.id, e.target.checked)} />
        {t.transactionDate} {t.description} {t.amount < 0 ? '-' : ''}${Math.abs(t.amount).toFixed(2)}{t.duplicateStatus === 'POSSIBLE_DUPLICATE' ? ' (possible duplicate)' : ''}</label></li>)}</ul>)}
  </fieldset>;
}
