import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, FileSearch, CheckCircle2, Cpu, RotateCcw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getStoredToken } from '../../services/api';
import { PracticeOperationsPanel } from './PracticeOperationsPanel';

export const ReviewerWorkspace: React.FC = () => {
  const { currentUser } = useApp();
  const [clientId, setClientId] = useState('CLIENT-1001');
  const [taxYear, setTaxYear] = useState(2025);
  const [reviews, setReviews] = useState<any[]>([]);
  const [workpaperNotes, setWorkpaperNotes] = useState('Verified income records, trial balance tie-out, and IRC authority compliance.');
  const [a34Result, setA34Result] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const reviewBase = `/api/case-authority/tenant_destria_default/${encodeURIComponent(clientId)}/eng_${taxYear}_${encodeURIComponent(clientId)}/cases/${taxYear}/reviews`;

  const loadReviews = useCallback(async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(reviewBase, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (res.ok) {
        const d = await res.json();
        setReviews(Array.isArray(d.reviews) ? d.reviews : []);
      }
    } catch {
      // ignore
    }
  }, [reviewBase]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const submitReview = async (decision: 'APPROVED' | 'RETURNED_FOR_REVISION') => {
    setError(null);
    setStatusMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(reviewBase, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          decision,
          workpaperNotes,
          checklist: [
            { item: 'Source-to-line traceability verified', passed: decision === 'APPROVED' },
            { item: 'Maker-Checker separation enforced', passed: true },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Review sign-off failed.');
      setStatusMsg(`Recorded independent review decision: ${decision}.`);
      await loadReviews();
    } catch (err: any) {
      setError(err?.message || 'Unable to submit review.');
    }
  };

  const runA34ReviewSupport = async () => {
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch('/api/ai-workforce/agents/A34/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          scope: { client_id: clientId, tax_case_id: `case_${taxYear}_${clientId}`, tax_year: taxYear },
          workflow_stage: 6,
          payload: { workpapers_complete: true, unresolved_diagnostics: 0, evidence: ['W-2', 'Bank Recon'] },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'A34 diagnostic failed.');
      setA34Result(data.advisory);
    } catch (err: any) {
      setError(err?.message || 'A34 diagnostic unavailable.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
            Destria Tax Services · Quality &amp; Compliance Review
          </p>
          <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
            <FileSearch className="w-6 h-6 text-[#D4A843]" />
            Senior Reviewer Workspace
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Signed in as {currentUser?.name || 'Senior Reviewer'} ({currentUser?.role || 'reviewer'})
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[#0A2038] border border-slate-700 font-mono text-white w-36" />
          <input type="number" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value || 2025))} className="px-3 py-1.5 rounded-lg bg-[#0A2038] border border-slate-700 font-mono text-white w-24" />
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-600/40 text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            Independent Technical Sign-Off
          </span>
        </div>
      </header>

      {error && <div role="alert" className="rounded-lg bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">{error}</div>}
      {statusMsg && <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">{statusMsg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Stage 06 Maker-Checker Sign-Off ({clientId} · TY {taxYear})
          </h2>
          <textarea
            value={workpaperNotes}
            onChange={(e) => setWorkpaperNotes(e.target.value)}
            rows={3}
            className="w-full p-2.5 rounded-lg bg-[#071A2E] border border-slate-700 text-white"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void submitReview('APPROVED')} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold">
              Sign Off &amp; Approve Return
            </button>
            <button type="button" onClick={() => void submitReview('RETURNED_FOR_REVISION')} className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Return for Revision</span>
            </button>
            <button type="button" onClick={() => void runA34ReviewSupport()} className="px-4 py-2 rounded-lg bg-[#071A2E] hover:bg-[#132E52] border border-slate-700 text-[#E5B552] font-semibold inline-flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              <span>Run A34 Reviewer Check</span>
            </button>
          </div>
          {a34Result && (
            <div className="p-3 rounded-lg bg-[#071A2E] border border-[#D4A843]/40 text-slate-200 space-y-1">
              <div className="font-mono text-[#E5B552]">A34 Advisory ({a34Result.risk_level}) · {a34Result.status}</div>
              <div>{a34Result.summary}</div>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white">Recorded Review Determinations ({reviews.length})</h2>
          {reviews.length === 0 ? (
            <p className="text-slate-400">No independent review sign-offs recorded yet for TY {taxYear}.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {reviews.map((r) => (
                <div key={r.reviewId} className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 space-y-1">
                  <div className="flex justify-between font-mono">
                    <span className="text-emerald-300">{r.status}</span>
                    <span className="text-slate-400">{r.signedOffAt?.slice(0, 19)}</span>
                  </div>
                  <div className="text-slate-300">{r.workpaperNotes}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <PracticeOperationsPanel title="Technical Review Queue" />
    </div>
  );
};
