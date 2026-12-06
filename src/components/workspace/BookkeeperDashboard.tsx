import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Calculator, ShieldCheck, PlusCircle, Lock, Unlock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getStoredToken } from '../../services/api';
import { PracticeOperationsPanel } from './PracticeOperationsPanel';

export const BookkeeperDashboard: React.FC = () => {
  const { currentUser } = useApp();
  const [clientId, setClientId] = useState('CLIENT-1001');
  const [taxYear, setTaxYear] = useState(2025);
  const [coa, setCoa] = useState<any[]>([]);
  const [statements, setStatements] = useState<any>(null);
  const [periods, setPeriods] = useState<any[]>([]);
  const [recons, setRecons] = useState<any[]>([]);
  const [debitCode, setDebitCode] = useState('1000');
  const [creditCode, setCreditCode] = useState('4000');
  const [amount, setAmount] = useState('1500.00');
  const [memo, setMemo] = useState('Client retainer & advisory fee deposit');
  const [stmtBalance, setStmtBalance] = useState('1500.00');
  const [bookBalance, setBookBalance] = useState('1500.00');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLedger = useCallback(async () => {
    setError(null);
    const token = getStoredToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    try {
      const [coaRes, stmtRes, perRes, recRes] = await Promise.all([
        fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/coa`, { headers }),
        fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/statements?taxYear=${taxYear}`, { headers }),
        fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/periods?taxYear=${taxYear}`, { headers }),
        fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/reconciliations?taxYear=${taxYear}`, { headers }),
      ]);
      if (coaRes.ok) setCoa((await coaRes.json()).items || []);
      if (stmtRes.ok) setStatements(await stmtRes.json());
      if (perRes.ok) setPeriods((await perRes.json()).items || []);
      if (recRes.ok) setRecons((await recRes.json()).items || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load accounting ledger.');
    }
  }, [clientId, taxYear]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handlePostEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const debitAcct = coa.find((a) => a.accountCode === debitCode);
    const creditAcct = coa.find((a) => a.accountCode === creditCode);
    if (!debitAcct || !creditAcct) {
      setError('Select valid debit and credit accounts from Chart of Accounts.');
      return;
    }
    const val = Number(amount || 0);
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/journal-entries`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          taxYear,
          entryDate: `${taxYear}-12-15`,
          memo,
          lines: [
            { accountId: debitAcct.accountId, debitAmount: val, creditAmount: 0, description: memo },
            { accountId: creditAcct.accountId, debitAmount: 0, creditAmount: val, description: memo },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Journal entry rejected.');
      setFeedback(`Posted balanced journal entry ${data.entryNumber} ($${val.toFixed(2)}).`);
      await loadLedger();
    } catch (err: any) {
      setError(err?.message || 'Failed to post journal entry.');
    }
  };

  const handleReconcile = async () => {
    setError(null);
    setFeedback(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/reconciliations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          taxYear,
          category: 'Operating Checking Reconciliation',
          statementBalance: Number(stmtBalance),
          bookBalance: Number(bookBalance),
          finalize: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Reconciliation error.');
      setFeedback(`Reconciliation recorded (${data.status}, variance $${Number(data.variance || 0).toFixed(2)}).`);
      await loadLedger();
    } catch (err: any) {
      setError(err?.message || 'Reconciliation failed.');
    }
  };

  const handlePeriodToggle = async (periodKey: string, currentStatus: string) => {
    setError(null);
    setFeedback(null);
    try {
      const token = getStoredToken();
      const action = currentStatus === 'OPEN' ? 'close' : 'reopen';
      const res = await fetch(`/api/accounting/clients/${encodeURIComponent(clientId)}/periods/${encodeURIComponent(periodKey)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ taxYear, action, reason: 'Bookkeeper close cycle toggle' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Period status update denied.');
      setFeedback(`Period ${periodKey} is now ${data.status}.`);
      await loadLedger();
    } catch (err: any) {
      setError(err?.message || 'Unable to change period status.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
            Destria Tax Services · Durable Accounting Ledger
          </p>
          <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[#D4A843]" />
            Bookkeeper &amp; Ledger Workspace
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Signed in as {currentUser?.name || 'Bookkeeper'} ({currentUser?.role || 'bookkeeper'})
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0A2038] border border-slate-700 font-mono text-white w-36"
          />
          <input
            type="number"
            value={taxYear}
            onChange={(e) => setTaxYear(Number(e.target.value || 2025))}
            className="px-3 py-1.5 rounded-lg bg-[#0A2038] border border-slate-700 font-mono text-white w-24"
          />
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A2038] border border-[#D4A843]/40 text-[#E5B552]">
            <Calculator className="w-4 h-4" />
            Double-Entry Authority
          </span>
        </div>
      </header>

      {error && <div role="alert" className="rounded-lg bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">{error}</div>}
      {feedback && <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">{feedback}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <form onSubmit={handlePostEntry} className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-[#D4A843]" />
            Post Balanced Journal Entry (SUM Debits = SUM Credits)
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-400">Debit Account</span>
              <select value={debitCode} onChange={(e) => setDebitCode(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#071A2E] border border-slate-700 text-white">
                {coa.map((a) => (
                  <option key={a.accountId} value={a.accountCode}>{a.accountCode} · {a.accountName}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Credit Account</span>
              <select value={creditCode} onChange={(e) => setCreditCode(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#071A2E] border border-slate-700 text-white">
                {coa.map((a) => (
                  <option key={a.accountId} value={a.accountCode}>{a.accountCode} · {a.accountName}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-400">Amount (USD)</span>
              <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#071A2E] border border-slate-700 text-white font-mono" />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Memo</span>
              <input value={memo} onChange={(e) => setMemo(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#071A2E] border border-slate-700 text-white" />
            </label>
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#D4A843] hover:bg-[#E5B552] text-[#06182B] font-bold">
            Post Journal Entry
          </button>
        </form>

        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Trial Balance, P&amp;L &amp; Bank Reconciliation
          </h2>
          {statements && (
            <div className="grid grid-cols-3 gap-2 font-mono text-center">
              <div className="p-2.5 rounded-lg bg-[#071A2E] border border-slate-700">
                <div className="text-[10px] text-slate-400">Debits = Credits</div>
                <div className="text-emerald-300 font-bold">${statements.trialBalance?.totalDebits}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#071A2E] border border-slate-700">
                <div className="text-[10px] text-slate-400">Net Income (P&amp;L)</div>
                <div className="text-[#E5B552] font-bold">${statements.profitAndLoss?.netIncome}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#071A2E] border border-slate-700">
                <div className="text-[10px] text-slate-400">Total Assets</div>
                <div className="text-white font-bold">${statements.balanceSheet?.totalAssets}</div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 items-end">
            <label className="block space-y-1">
              <span className="text-slate-400">Bank Statement</span>
              <input value={stmtBalance} onChange={(e) => setStmtBalance(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Book Balance</span>
              <input value={bookBalance} onChange={(e) => setBookBalance(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <button type="button" onClick={() => void handleReconcile()} className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-semibold">
              Finalize Recon ({recons.length})
            </button>
          </div>
          {periods.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-700/60">
              {periods.map((p) => (
                <button
                  key={p.periodKey}
                  type="button"
                  onClick={() => void handlePeriodToggle(p.periodKey, p.status)}
                  className="px-2.5 py-1 rounded bg-[#071A2E] border border-slate-700 font-mono inline-flex items-center gap-1"
                >
                  {p.status === 'OPEN' ? <Unlock className="w-3 h-3 text-emerald-400" /> : <Lock className="w-3 h-3 text-amber-400" />}
                  <span>{p.periodKey}: {p.status}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <PracticeOperationsPanel title="Client Ledger &amp; Close Schedule" />
    </div>
  );
};
