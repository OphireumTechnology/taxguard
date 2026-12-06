import React from 'react';
import { Calculator, RotateCcw, ArrowRight } from 'lucide-react';
import {
  PRINCIPAL_PACKAGES,
  type EstimatorInput,
  type PricingEstimateBreakdown,
  type PrincipalPackageId,
} from '../../../config/pricingCatalog';

interface InteractiveCostEstimatorProps {
  input: EstimatorInput;
  breakdown: PricingEstimateBreakdown;
  onChangeInput: (patch: Partial<EstimatorInput>) => void;
  onRemoveServiceId: (id: string) => void;
  onReset: () => void;
  onRequestPersonalizedConsultation: () => void;
}

export const InteractiveCostEstimator: React.FC<InteractiveCostEstimatorProps> = ({
  input,
  breakdown,
  onChangeInput,
  onReset,
  onRequestPersonalizedConsultation,
}) => {
  const steppers: Array<{ key: keyof EstimatorInput; label: string }> = [
    { key: 'additionalBusinessEntities', label: 'Additional Business Entities' },
    { key: 'additionalStateReturns', label: 'Additional State Returns' },
    { key: 'form1099Count', label: 'Form 1099 Filings' },
    { key: 'bookkeepingCleanupMonths', label: 'Bookkeeping Cleanup Months' },
    { key: 'taxStrategyHours', label: 'Tax Strategy Hours' },
    { key: 'executiveConsultHours', label: 'Executive Consultation Hours' },
  ];

  return (
    <section id="pricing-estimator" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 scroll-mt-24">
      <div className="rounded-3xl bg-[#0C2440] border border-[#D4A843]/40 p-7 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 shadow-2xl">
        <div className="lg:col-span-7 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[#E5B552] text-xs font-bold uppercase tracking-wider">
              <Calculator className="w-4 h-4" />
              <span>Interactive Scope Estimator</span>
            </div>
            <button
              type="button"
              onClick={onReset}
              className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <label className="block space-y-1.5 text-xs">
            <span className="text-slate-200 font-semibold">Base Package Tier</span>
            <select
              value={input.selectedPackageId}
              onChange={(e) => onChangeInput({ selectedPackageId: e.target.value as PrincipalPackageId })}
              className="w-full rounded-xl bg-[#071A2E] border border-[#1E3A5F] px-3 py-2.5 text-sm text-white"
            >
              {PRINCIPAL_PACKAGES.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.name} — ${(pkg.startingFeeCents / 100).toLocaleString()}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {steppers.map((s) => {
              const val = Number(input[s.key] || 0);
              return (
                <div key={s.key} className="p-3.5 rounded-xl bg-[#071A2E] border border-[#1E3A5F] flex items-center justify-between">
                  <span className="text-xs text-slate-200">{s.label}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeInput({ [s.key]: Math.max(0, val - 1) })}
                      className="w-7 h-7 rounded-lg bg-[#0C2440] border border-slate-700 text-white"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-xs font-mono text-white">{val}</span>
                    <button
                      type="button"
                      onClick={() => onChangeInput({ [s.key]: val + 1 })}
                      className="w-7 h-7 rounded-lg bg-[#0C2440] border border-slate-700 text-white"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#071A2E] border border-[#1E3A5F] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <h3 className="font-serif text-xl font-bold text-white">Estimated Engagement Scope</h3>
            <ul className="space-y-2 text-xs">
              {breakdown.lineItems.map((item, idx) => (
                <li key={idx} className="flex justify-between text-slate-300">
                  <span>{item.label}</span>
                  <span className="font-mono text-white">${(item.amountCents / 100).toLocaleString()}</span>
                </li>
              ))}
            </ul>
            <div className="pt-4 border-t border-slate-700 flex items-baseline justify-between">
              <span className="text-xs font-semibold text-slate-300">Estimated Total</span>
              <span className="text-3xl font-extrabold text-[#E5B552]">
                ${(breakdown.totalEstimatedCents / 100).toLocaleString()}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestPersonalizedConsultation}
            className="w-full py-3.5 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center justify-center gap-2"
          >
            <span>Request Personalized Proposal</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
