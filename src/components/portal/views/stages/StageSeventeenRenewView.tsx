import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, ShieldCheck, CalendarPlus } from 'lucide-react';
import { getStoredToken } from '../../../../services/api';

interface StageSeventeenRenewViewProps {
  clientId: string;
  selectedTaxYear: number;
  clientName?: string;
  onCommissionNewTaxYear?: (nextYear: number) => void;
}

export const StageSeventeenRenewView: React.FC<StageSeventeenRenewViewProps> = ({
  clientId,
  selectedTaxYear,
  clientName,
  onCommissionNewTaxYear,
}) => {
  const nextYear = selectedTaxYear + 1;
  const engagementId = `eng_${selectedTaxYear}_${clientId}`;
  const renewUrl = `/api/case-authority/tenant_destria_default/${encodeURIComponent(clientId)}/${encodeURIComponent(engagementId)}/cases/${selectedTaxYear}/renew`;

  const [renewals, setRenewals] = useState<any[]>([]);
  const [feeQuote, setFeeQuote] = useState('1250.00');
  const [consentChecked, setConsentChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRenewals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(renewUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setRenewals(Array.isArray(data.renewals) ? data.renewals : []);
    } catch {
      // ignore initial error
    } finally {
      setLoading(false);
    }
  }, [renewUrl]);

  useEffect(() => {
    void loadRenewals();
  }, [loadRenewals]);

  const handleCommission = async (action: 'offer' | 'consent') => {
    if (action === 'consent' && !consentChecked) {
      setError(`Explicit taxpayer consent is required to commission Tax Year ${nextYear}.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const token = getStoredToken();
      const res = await fetch(renewUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          targetTaxYear: nextYear,
          feeQuote: Number(feeQuote || 1250),
          action,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to process engagement renewal.');
      setMessage(`Tax Year ${nextYear} Engagement ${data.status} (${data.newEngagementId || 'Pending'}).`);
      await loadRenewals();
      if (action === 'consent') onCommissionNewTaxYear?.(nextYear);
    } catch (err: any) {
      setError(err?.message || 'Renewal submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="max-w-5xl mx-auto p-6 space-y-6 text-slate-100">
      <div className="rounded-2xl bg-[#0A1F38] border border-[#183458] p-6 space-y-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
          Stage 17 of 18 · Annual Engagement Renewal
        </span>
        <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
          <CalendarPlus className="w-6 h-6 text-[#C6A15B]" />
          Commission Tax Year {nextYear} Engagement
        </h1>
        <p className="text-xs text-slate-300">
          Client: <strong className="text-white">{clientName || clientId}</strong> · Prior Cycle TY {selectedTaxYear}
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-950/60 border border-red-500/40 p-4 text-xs text-red-200">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl bg-emerald-950/60 border border-emerald-500/40 p-4 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{message}</span>
        </div>
      )}

      <div className="rounded-2xl bg-[#0A1F38] border border-[#183458] p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">New Tax Year Authorization &amp; Fee Quote</h2>
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <ShieldCheck className="w-4 h-4" /> Explicit New-Year Consent Enforced
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-slate-400">Estimated Engagement Fee (USD)</span>
            <input
              type="number"
              step="0.01"
              value={feeQuote}
              onChange={(e) => setFeeQuote(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#06172C] border border-slate-700 text-white outline-none"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => void handleCommission('offer')}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-[#06172C] hover:bg-[#132E52] border border-[#183458] text-slate-200 font-semibold"
            >
              Prepare Renewal Offer
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2 cursor-pointer pt-2 border-t border-slate-700/60">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-slate-300">
            I explicitly authorize DESTRIA TAX SERVICES, LLC to open a new Tax Year {nextYear} engagement, establish IRC § 7216 consent, and initialize a new workflow case.
          </span>
        </label>

        <button
          type="button"
          onClick={() => void handleCommission('consent')}
          disabled={submitting}
          className="px-5 py-2.5 rounded-xl bg-[#C6A15B] hover:bg-[#D9BF7A] text-[#06172C] font-bold inline-flex items-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
          <span>Commission New Tax Year {nextYear} Engagement</span>
        </button>

        {!loading && renewals.length > 0 && (
          <div className="pt-3 border-t border-slate-700/60 space-y-2">
            <div className="font-bold text-slate-300">Recorded Renewals</div>
            {renewals.map((r) => (
              <div key={r.renewalId} className="p-3 rounded-lg bg-[#06172C] border border-slate-700/60 flex items-center justify-between">
                <span>
                  TY {r.targetTaxYear} · Engagement <span className="font-mono text-[#E5B552]">{r.newEngagementId || 'Pending'}</span>
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-600/40 text-emerald-300 font-mono text-[11px]">
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
