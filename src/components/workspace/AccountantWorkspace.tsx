import React, { useState } from 'react';
import { Briefcase, Calculator, ShieldCheck, Plus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getStoredToken } from '../../services/api';
import { PracticeOperationsPanel } from './PracticeOperationsPanel';
import { TeamWorkloadPanel } from './TeamWorkloadPanel';

export const AccountantWorkspace: React.FC = () => {
  const { currentUser } = useApp();
  const [clientId, setClientId] = useState('CLIENT-1001');
  const [taxYear, setTaxYear] = useState(2025);
  const [filingStatus, setFilingStatus] = useState<'SINGLE' | 'MFJ' | 'HOH'>('SINGLE');
  const [wages, setWages] = useState('115000');
  const [schedC, setSchedC] = useState('28000');
  const [withholding, setWithholding] = useState('19500');
  const [calcResult, setCalcResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const caseBase = `/api/case-authority/tenant_destria_default/${encodeURIComponent(clientId)}/eng_${taxYear}_${encodeURIComponent(clientId)}/cases/${taxYear}`;

  const handleCertifyFact = async () => {
    setError(null);
    setStatusMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${caseBase}/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          category: 'wages',
          subcategory: 'Form W-2',
          description: `Certified W-2 Wages for ${clientId}`,
          amount: Number(wages || 0),
          sourceDocumentName: 'W2_2025_Verified.pdf',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to certify Stage 04 fact.');
      setStatusMsg(`Certified Stage 04 tax fact (${data.record?.recordId}).`);
    } catch (err: any) {
      setError(err?.message || 'Unable to certify record.');
    }
  };

  const handleRunTaxEngine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${caseBase}/1040-calculation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          formType: '1040',
          filingStatus,
          wagesSalariesTips: Number(wages || 0),
          businessIncome: Number(schedC || 0),
          totalWithholding: Number(withholding || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Tax calculation failed.');
      setCalcResult(data.calculation);
      setStatusMsg(`Deterministic TY ${taxYear} Form 1040 calculation persisted.`);
    } catch (err: any) {
      setError(err?.message || 'Unable to compute tax return.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
            Destria Tax Services · CPA &amp; Preparer Workspace
          </p>
          <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-[#D4A843]" />
            Accountant Preparation Workspace
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Signed in as {currentUser?.name || 'Authorized Accountant'} ({currentUser?.role || 'accountant'})
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-600/40 text-xs text-emerald-300">
          <ShieldCheck className="w-4 h-4" />
          Circular 230 Preparer Authority
        </span>
      </header>

      {error && <div role="alert" className="rounded-lg bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">{error}</div>}
      {statusMsg && <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">{statusMsg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <form onSubmit={handleRunTaxEngine} className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#D4A843]" />
            Stage 04 Fact Certification &amp; Stage 09 Form 1040 Calculation
          </h2>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">Client ID</span>
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Tax Year</span>
              <input type="number" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value || 2025))} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Filing Status</span>
              <select value={filingStatus} onChange={(e) => setFilingStatus(e.target.value as any)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 text-white">
                <option value="SINGLE">Single</option>
                <option value="MFJ">Married Filing Jointly</option>
                <option value="HOH">Head of Household</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-slate-400">W-2 Wages</span>
              <input type="number" value={wages} onChange={(e) => setWages(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Schedule C Net</span>
              <input type="number" value={schedC} onChange={(e) => setSchedC(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Withholding</span>
              <input type="number" value={withholding} onChange={(e) => setWithholding(e.target.value)} className="w-full px-2.5 py-1.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-white" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleCertifyFact()} className="px-3.5 py-2 rounded-lg bg-[#071A2E] hover:bg-[#132E52] border border-slate-700 text-white inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5 text-[#D4A843]" />
              <span>Certify Stage 04 Fact</span>
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#D4A843] hover:bg-[#E5B552] text-[#06182B] font-bold">
              Compute Deterministic Form 1040
            </button>
          </div>
        </form>

        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-2">
          <h2 className="text-sm font-bold text-white">Calculated Return Output</h2>
          {calcResult ? (
            <dl className="grid grid-cols-2 gap-y-1.5 font-mono">
              <dt className="text-slate-400">Total Income</dt>
              <dd className="text-right text-white">${Number(calcResult.totalIncome).toLocaleString()}</dd>
              <dt className="text-slate-400">Adjusted Gross Income</dt>
              <dd className="text-right text-white">${Number(calcResult.adjustedGrossIncome).toLocaleString()}</dd>
              <dt className="text-slate-400">QBI Deduction (§199A)</dt>
              <dd className="text-right text-emerald-300">-${Number(calcResult.qbiDeduction).toLocaleString()}</dd>
              <dt className="text-slate-400">Taxable Income</dt>
              <dd className="text-right text-white">${Number(calcResult.taxableIncome).toLocaleString()}</dd>
              <dt className="text-slate-400">Total Federal Tax (incl. SE)</dt>
              <dd className="text-right text-[#E5B552]">${Number(calcResult.taxCalculated).toLocaleString()}</dd>
              <dt className="text-slate-400">Net Refund / (Owed)</dt>
              <dd className={`text-right font-bold ${Number(calcResult.netRefundOrAmountOwed) >= 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                ${Number(calcResult.netRefundOrAmountOwed).toLocaleString()}
              </dd>
            </dl>
          ) : (
            <p className="text-slate-400">Run Form 1040 calculation to inspect deterministic federal &amp; SC-1040 output.</p>
          )}
        </div>
      </div>

      <PracticeOperationsPanel title="Assigned Client Return Queue" />
      <TeamWorkloadPanel />
    </div>
  );
};
