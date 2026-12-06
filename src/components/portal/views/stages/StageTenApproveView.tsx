import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileCheck2, ShieldAlert, ArrowRight, Lock } from 'lucide-react';
import { getStoredToken } from '../../../../services/api';

interface StageTenApproveViewProps {
  clientId: string;
  selectedTaxYear: number;
  clientName?: string;
  onNavigateToStageEleven?: () => void;
  onServerWorkflowRefresh?: () => void;
}

export const StageTenApproveView: React.FC<StageTenApproveViewProps> = ({
  clientId,
  selectedTaxYear,
  clientName,
  onNavigateToStageEleven,
  onServerWorkflowRefresh,
}) => {
  const [approvals, setApprovals] = useState<any[]>([]);
  const [calculation, setCalculation] = useState<any>(null);
  const [attestationChecked, setAttestationChecked] = useState(false);
  const [signerName, setSignerName] = useState(clientName || '');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const engagementId = `eng_${selectedTaxYear}_${clientId}`;
  const approveEndpoint = `/api/case-authority/tenant_destria_default/${encodeURIComponent(clientId)}/${encodeURIComponent(engagementId)}/cases/${selectedTaxYear}/approve`;

  const loadApprovalState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(approveEndpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to load Stage 10 approval state.');
      setApprovals(Array.isArray(data.approvals) ? data.approvals : []);
      setCalculation(data.calculation || null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load approval state.');
    } finally {
      setLoading(false);
    }
  }, [approveEndpoint]);

  useEffect(() => {
    void loadApprovalState();
  }, [loadApprovalState]);

  const handleSubmitApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attestationChecked || signerName.trim().length < 2) {
      setError('Please check the authorization attestation and enter your full legal name.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(approveEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          attestationText: `Taxpayer ${signerName.trim()} approves the TY ${selectedTaxYear} draft tax return figures for Stage 11 signature packaging.`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Return approval rejected.');
      setSuccessMsg(`TY ${selectedTaxYear} Return Approval Sealed (${data?.approval?.hashSeal?.slice(0, 16) || 'VERIFIED'}).`);
      await loadApprovalState();
      onServerWorkflowRefresh?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to submit return approval.');
    } finally {
      setSubmitting(false);
    }
  };

  const latestApproval = approvals[0];

  return (
    <section className="max-w-5xl mx-auto p-6 space-y-6 text-slate-100">
      <div className="rounded-2xl bg-[#0A1F38] border border-[#183458] p-6 space-y-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
          Stage 10 of 18 · Taxpayer Approval Gate
        </span>
        <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
          <FileCheck2 className="w-6 h-6 text-[#C6A15B]" />
          Final Return Review &amp; Taxpayer Approval ({selectedTaxYear})
        </h1>
        <p className="text-xs text-slate-300">
          Taxpayer: <strong className="text-white">{clientName || clientId}</strong> · Engagement{' '}
          <span className="font-mono text-[#E5B552]">{engagementId}</span>
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-500/40 p-4 text-xs text-red-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" className="rounded-xl bg-emerald-950/60 border border-emerald-500/40 p-4 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            {successMsg}
          </span>
          {onNavigateToStageEleven && (
            <button
              type="button"
              onClick={onNavigateToStageEleven}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5"
            >
              <span>Proceed to Stage 11 Sign</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="p-6 rounded-xl bg-[#0A1F38] border border-[#183458] text-xs text-slate-400">
          Loading authoritative calculation and review status...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-[#0A1F38] border border-[#183458] p-5 space-y-3">
            <h2 className="text-sm font-bold text-white border-b border-slate-700/60 pb-2">
              Deterministic Return Summary (Form 1040)
            </h2>
            {calculation ? (
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-slate-400">Filing Status</dt>
                <dd className="text-right font-mono text-white">{calculation.filingStatus}</dd>
                <dt className="text-slate-400">Adjusted Gross Income</dt>
                <dd className="text-right font-mono text-white">${Number(calculation.adjustedGrossIncome || 0).toLocaleString()}</dd>
                <dt className="text-slate-400">Taxable Income</dt>
                <dd className="text-right font-mono text-white">${Number(calculation.taxableIncome || 0).toLocaleString()}</dd>
                <dt className="text-slate-400">Total Federal Tax</dt>
                <dd className="text-right font-mono text-[#E5B552]">${Number(calculation.taxCalculated || 0).toLocaleString()}</dd>
                <dt className="text-slate-400">Net Refund / (Owed)</dt>
                <dd className={`text-right font-mono font-bold ${Number(calculation.netRefundOrAmountOwed || 0) >= 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                  ${Number(calculation.netRefundOrAmountOwed || 0).toLocaleString()}
                </dd>
              </dl>
            ) : (
              <p className="text-xs text-amber-300">
                No Stage 09 calculation recorded yet. Complete Stage 09 preparation &amp; Stage 06 independent review before approving.
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-[#0A1F38] border border-[#183458] p-5 space-y-4">
            <h2 className="text-sm font-bold text-white border-b border-slate-700/60 pb-2">
              Cryptographic Approval Seal
            </h2>
            {latestApproval ? (
              <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-500/30 space-y-2 text-xs">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Lock className="w-4 h-4" />
                  Approval Recorded ({latestApproval.status})
                </div>
                <div className="text-slate-300">{latestApproval.attestationText}</div>
                <div className="font-mono text-[11px] text-slate-400 break-all">
                  SHA-256 Seal: {latestApproval.hashSeal}
                </div>
                <div className="text-[11px] text-slate-400">
                  Approved At: {latestApproval.approvedAt}
                </div>
                {onNavigateToStageEleven && (
                  <button
                    type="button"
                    onClick={onNavigateToStageEleven}
                    className="mt-2 px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#D9BF7A] text-[#06172C] font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <span>Continue to Stage 11 Sign</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmitApproval} className="space-y-3 text-xs">
                <p className="text-slate-300">
                  Approval seals your Stage 09 calculations under separate Preparer &amp; Independent Reviewer authority before generating Form 8879 e-signature packages.
                </p>
                <label className="block space-y-1">
                  <span className="text-slate-400">Authorized Signer Legal Name</span>
                  <input
                    type="text"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="Enter full legal name"
                    className="w-full px-3 py-2 rounded-lg bg-[#06172C] border border-slate-700 text-white outline-none"
                  />
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attestationChecked}
                    onChange={(e) => setAttestationChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-slate-300">
                    I have reviewed the TY {selectedTaxYear} draft tax figures and authorize preparation of the Form 8879 signature package.
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={submitting || !calculation}
                  className="w-full py-2.5 rounded-xl bg-[#C6A15B] hover:bg-[#D9BF7A] text-[#06172C] font-bold disabled:opacity-50"
                >
                  {submitting ? 'Sealing Approval...' : 'Submit Taxpayer Return Approval'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
