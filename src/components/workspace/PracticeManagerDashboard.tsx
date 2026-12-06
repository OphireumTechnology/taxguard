import React, { useState } from 'react';
import { LayoutDashboard, BellPlus, RotateCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getStoredToken } from '../../services/api';
import { PracticeOperationsPanel } from './PracticeOperationsPanel';
import { TeamWorkloadPanel } from './TeamWorkloadPanel';

export const PracticeManagerDashboard: React.FC = () => {
  const { currentUser } = useApp();
  const [clientId, setClientId] = useState('CLIENT-1001');
  const [taxYear, setTaxYear] = useState(2025);
  const [noticeCode, setNoticeCode] = useState('CP2000');
  const [dueDate, setDueDate] = useState('2026-05-01');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLogNotice = async () => {
    setError(null);
    setMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch('/api/monitoring/notices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          clientId,
          taxYear,
          jurisdiction: 'IRS',
          noticeCode,
          title: `IRS ${noticeCode} Statutory Notice Monitoring`,
          dueDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to log tax notice.');
      setMsg(`Logged tax notice ${data.itemId} (SLA L${data.escalationLevel}).`);
    } catch (err: any) {
      setError(err?.message || 'Notice creation failed.');
    }
  };

  const handleRunRollover = async () => {
    setError(null);
    setMsg(null);
    try {
      const token = getStoredToken();
      const engId = `eng_${taxYear}_${clientId}`;
      const res = await fetch(
        `/api/case-authority/tenant_destria_default/${encodeURIComponent(clientId)}/${encodeURIComponent(engId)}/cases/${taxYear}/rollover`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ toTaxYear: taxYear + 1 }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Annual rollover failed.');
      setMsg(`Atomic rollover completed: ${data.newEngagementId} · ${data.carryoverChecklistCount} carryovers transferred.`);
    } catch (err: any) {
      setError(err?.message || 'Rollover error.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <header className="border-b border-slate-700/60 pb-4">
        <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
          Destria Tax Services · Practice Management
        </p>
        <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
          <LayoutDashboard className="w-6 h-6 text-[#D4A843]" />
          Practice Manager Dashboard
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Signed in as {currentUser?.name || 'Practice Manager'} ({currentUser?.role || 'practice_manager'})
        </p>
      </header>

      {error && <div role="alert" className="rounded-lg bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">{error}</div>}
      {msg && <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">{msg}</div>}

      <section className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 flex flex-wrap items-end gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-slate-400">Client ID</span>
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} className="px-3 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white w-36 block" />
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Tax Year</span>
          <input type="number" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value || 2025))} className="px-3 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white w-24 block" />
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Notice Code</span>
          <input value={noticeCode} onChange={(e) => setNoticeCode(e.target.value)} className="px-3 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white w-28 block" />
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Response Due Date</span>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="px-3 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white block" />
        </label>
        <button type="button" onClick={() => void handleLogNotice()} className="px-3.5 py-2 rounded-lg bg-[#071A2E] hover:bg-[#132E52] border border-slate-700 text-[#E5B552] font-semibold inline-flex items-center gap-1.5">
          <BellPlus className="w-3.5 h-3.5" />
          <span>Record IRS Notice</span>
        </button>
        <button type="button" onClick={() => void handleRunRollover()} className="px-4 py-2 rounded-lg bg-[#D4A843] hover:bg-[#E5B552] text-[#06182B] font-bold inline-flex items-center gap-1.5">
          <RotateCw className="w-3.5 h-3.5" />
          <span>Execute Atomic Rollover ({taxYear} → {taxYear + 1})</span>
        </button>
      </section>

      <TeamWorkloadPanel />
      <PracticeOperationsPanel title="Practice-Wide Engagement Pipeline" />
    </div>
  );
};
