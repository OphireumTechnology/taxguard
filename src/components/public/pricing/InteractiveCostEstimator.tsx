import React from 'react';
import {
  AlertTriangle,
  Calculator,
  CalendarCheck,
  CheckCircle2,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  PRINCIPAL_PACKAGES,
  STANDALONE_SERVICES,
  formatUsdFromCents,
  type EstimatorBreakdown,
  type EstimatorInput,
  type PrincipalPackageId,
} from '../../../config/pricingCatalog';

interface InteractiveCostEstimatorProps {
  input: EstimatorInput;
  breakdown: EstimatorBreakdown;
  onChangeInput: (patch: Partial<EstimatorInput>) => void;
  onRemoveServiceId: (id: string) => void;
  onReset: () => void;
  onRequestPersonalizedConsultation: () => void;
}

interface QuantityStepperProps {
  id: string;
  label: string;
  rateLabel: string;
  value: number;
  max: number;
  onChange: (next: number) => void;
  hint?: string;
}

const QuantityStepper: React.FC<QuantityStepperProps> = ({
  id,
  label,
  rateLabel,
  value,
  max,
  onChange,
  hint,
}) => (
  <div className="flex items-center justify-between gap-4 py-3.5 border-b border-[rgba(148,163,184,0.14)] last:border-b-0">
    <div className="space-y-0.5 min-w-0">
      <label htmlFor={id} className="block text-sm font-medium text-white">
        {label}
      </label>
      <div className="text-xs text-[#A9B7C8]">
        {rateLabel}
        {hint ? ` · ${hint}` : ''}
      </div>
    </div>

    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={() => onChange(Math.max(0, value - 1))}
        disabled={value <= 0}
        aria-label={`Decrease ${label}`}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#071A2E] text-white hover:border-[#D4A843] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <Minus aria-hidden="true" className="h-4 w-4" />
      </button>

      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        value={value}
        onChange={(e) => {
          const parsed = Number.parseInt(e.target.value, 10);
          if (Number.isNaN(parsed)) {
            onChange(0);
          } else {
            onChange(Math.max(0, Math.min(max, parsed)));
          }
        }}
        className="h-10 w-16 rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#071A2E] text-center text-sm font-semibold text-white tabular-nums focus:border-[#D4A843] focus:outline-none"
      />

      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label={`Increase ${label}`}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#071A2E] text-white hover:border-[#D4A843] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <Plus aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  </div>
);

export const InteractiveCostEstimator: React.FC<InteractiveCostEstimatorProps> = ({
  input,
  breakdown,
  onChangeInput,
  onRemoveServiceId,
  onReset,
  onRequestPersonalizedConsultation,
}) => {
  const quickAddServices = STANDALONE_SERVICES.filter((svc) =>
    [
      'svc_schedule_c',
      'svc_schedule_e',
      'svc_schedule_d',
      'svc_crypto_reporting',
      'svc_form_1120s',
      'svc_form_1065',
      'svc_llc_formation',
      'svc_scorp_election',
      'svc_irs_notice',
      'svc_quickbooks_setup',
      'svc_financial_statements',
      'svc_business_credit_consult',
    ].includes(svc.id)
  );

  const toggleService = (id: string) => {
    const exists = input.selectedServiceIds.includes(id);
    onChangeInput({
      selectedServiceIds: exists
        ? input.selectedServiceIds.filter((s) => s !== id)
        : [...input.selectedServiceIds, id],
    });
  };

  return (
    <section
      id="pricing-estimator"
      aria-labelledby="cost-estimator-heading"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-20 scroll-mt-28 space-y-8"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[rgba(148,163,184,0.16)] pb-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
            Interactive Service Cost Estimator
          </p>
          <h2
            id="cost-estimator-heading"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Build Your Planning Estimate
          </h2>
          <p className="text-sm text-[#A9B7C8] leading-relaxed">
            Combine a principal engagement package with modular services and filing counts. Recurring, one-time, per-return, annual, and hourly fees stay cleanly separated with automatic duplicate-charge prevention.
          </p>
        </div>

        <button
          type="button"
          onClick={onReset}
          className="self-start md:self-auto inline-flex items-center gap-1.5 rounded-xl border border-[rgba(148,163,184,0.25)] bg-[#0D2745] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
          <span>Reset Estimator</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Configuration Column */}
        <div className="lg:col-span-7 space-y-8">
          {/* Step 1: Select Principal Package */}
          <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-bold text-white">
                01. Select Principal Engagement Package
              </h3>
              <p className="text-xs text-[#A9B7C8]">
                Choose a starting package or select Standalone Services Only.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Principal pricing package">
              {PRINCIPAL_PACKAGES.map((pkg) => {
                const checked = input.selectedPackageId === pkg.id;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => onChangeInput({ selectedPackageId: pkg.id })}
                    className={`rounded-xl border p-4 text-left transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
                      checked
                        ? 'border-[#D4A843] bg-[#102D4F] ring-1 ring-[#D4A843]/50'
                        : 'border-[rgba(148,163,184,0.2)] bg-[#071A2E] hover:border-[rgba(212,168,67,0.45)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif text-base font-bold text-white">{pkg.name}</span>
                      {pkg.isPopular && (
                        <span className="text-[11px] font-semibold text-[#E1BB60]">Popular</span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-[#E1BB60] font-semibold tabular-nums">
                      Starting at {formatUsdFromCents(pkg.startingFeeCents)} {pkg.billingLabel}
                    </div>
                    <div className="mt-1 text-[11px] text-[#A9B7C8]">
                      {pkg.onboardingFeeCents !== null
                        ? `${formatUsdFromCents(pkg.onboardingFeeCents)} onboarding · ${pkg.engagementPeriod}`
                        : pkg.engagementPeriod}
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                role="radio"
                aria-checked={input.selectedPackageId === null}
                onClick={() => onChangeInput({ selectedPackageId: null })}
                className={`rounded-xl border p-4 text-left transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
                  input.selectedPackageId === null
                    ? 'border-[#D4A843] bg-[#102D4F] ring-1 ring-[#D4A843]/50'
                    : 'border-[rgba(148,163,184,0.2)] bg-[#071A2E] hover:border-[rgba(212,168,67,0.45)]'
                }`}
              >
                <div className="font-serif text-base font-bold text-white">
                  Standalone Services Only
                </div>
                <div className="mt-1 text-xs text-[#A9B7C8]">
                  Build a modular estimate from individual catalog services
                </div>
                <div className="mt-1 text-[11px] text-[#94A3B8]">No monthly subscription</div>
              </button>
            </div>
          </div>

          {/* Step 2: Specify Quantities */}
          <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] p-6 space-y-2">
            <div className="space-y-1 pb-2">
              <h3 className="font-serif text-xl font-bold text-white">
                02. Entities, Filings, Cleanup &amp; Advisory Hours
              </h3>
              <p className="text-xs text-[#A9B7C8]">
                Specify estimated volume for entities, multi-state returns, vendor 1099s, catch-up months, and hourly advisory.
              </p>
            </div>

            <QuantityStepper
              id="est-additional-entities"
              label="Additional business entities"
              rateLabel="Starting at $395 / month each"
              hint={
                input.selectedPackageId === 'plan_business_advisory'
                  ? 'Beyond 1 primary entity'
                  : input.selectedPackageId === 'plan_premium_family_office'
                    ? 'Scoped as custom multi-entity advisory'
                    : undefined
              }
              value={input.additionalBusinessEntities}
              max={25}
              onChange={(v) => onChangeInput({ additionalBusinessEntities: v })}
            />

            <QuantityStepper
              id="est-additional-states"
              label="Additional state tax returns"
              rateLabel="Starting at $95 / state return"
              value={input.additionalStateReturns}
              max={50}
              onChange={(v) => onChangeInput({ additionalStateReturns: v })}
            />

            <QuantityStepper
              id="est-1099-forms"
              label="1099 preparation and filing"
              rateLabel="Starting at $35 / form"
              value={input.form1099Count}
              max={500}
              onChange={(v) => onChangeInput({ form1099Count: v })}
            />

            <QuantityStepper
              id="est-cleanup-months"
              label="Bookkeeping cleanup months"
              rateLabel="Starting at $195 / month cleaned up"
              value={input.bookkeepingCleanupMonths}
              max={60}
              onChange={(v) => onChangeInput({ bookkeepingCleanupMonths: v })}
            />

            <QuantityStepper
              id="est-tax-strategy-hours"
              label="Tax strategy consultation hours"
              rateLabel="Starting at $295 / hour"
              value={input.taxStrategyHours}
              max={100}
              onChange={(v) => onChangeInput({ taxStrategyHours: v })}
            />

            <QuantityStepper
              id="est-executive-hours"
              label="Executive business consultation hours"
              rateLabel="Starting at $395 / hour"
              value={input.executiveConsultHours}
              max={100}
              onChange={(v) => onChangeInput({ executiveConsultHours: v })}
            />
          </div>

          {/* Step 3: Additional Modular Services */}
          <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-bold text-white">
                03. Common Additional &amp; Standalone Services
              </h3>
              <p className="text-xs text-[#A9B7C8]">
                Toggle common services below, or add any of the 35 services from the catalog above.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {quickAddServices.map((svc) => {
                const selected = input.selectedServiceIds.includes(svc.id);
                const rule = input.selectedPackageId
                  ? svc.inclusionByPackage[input.selectedPackageId]
                  : null;
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => toggleService(svc.id)}
                    aria-pressed={selected}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-[#D4A843] bg-[#102D4F]'
                        : 'border-[rgba(148,163,184,0.18)] bg-[#071A2E] hover:border-[rgba(212,168,67,0.45)]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-white leading-snug">
                        {svc.name}
                      </div>
                      <div className="text-[11px] text-[#E1BB60] tabular-nums">
                        {formatUsdFromCents(svc.startingFeeCents)} {svc.billingUnitLabel}
                      </div>
                      {rule && rule.behavior !== 'separate' && (
                        <div className="text-[11px] text-[#A9B7C8]">
                          {rule.behavior === 'included' ? 'Included in package' : 'Scope review'}
                        </div>
                      )}
                    </div>
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        selected
                          ? 'border-[#D4A843] bg-[#D4A843] text-[#06182B]'
                          : 'border-slate-600 text-slate-400'
                      }`}
                    >
                      {selected ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Extra catalog services added outside quick list */}
            {input.selectedServiceIds.filter(
              (id) => !quickAddServices.some((q) => q.id === id)
            ).length > 0 && (
              <div className="pt-3 border-t border-[rgba(148,163,184,0.14)] space-y-2">
                <div className="text-xs font-semibold text-[#A9B7C8]">
                  Additional catalog services in your estimate:
                </div>
                <div className="flex flex-wrap gap-2">
                  {input.selectedServiceIds
                    .filter((id) => !quickAddServices.some((q) => q.id === id))
                    .map((id) => {
                      const svc = STANDALONE_SERVICES.find((s) => s.id === id);
                      if (!svc) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onRemoveServiceId(id)}
                          aria-label={`Remove ${svc.name} from estimate`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(212,168,67,0.4)] bg-[#071A2E] px-3 py-1.5 text-xs text-white hover:border-red-400/60"
                        >
                          <span>{svc.name}</span>
                          <X aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Live Estimate Breakdown Panel */}
        <aside
          aria-label="Estimated planning summary"
          aria-live="polite"
          className="lg:col-span-5 lg:sticky lg:top-[136px] rounded-2xl border border-[rgba(212,168,67,0.48)] bg-gradient-to-b from-[#102D4F] to-[#071A2E] p-6 sm:p-7 space-y-6 shadow-xl shadow-black/25"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[rgba(148,163,184,0.18)] pb-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D4A843]">
                <Calculator aria-hidden="true" className="h-4 w-4" />
                <span>Planning Estimate Summary</span>
              </div>
              <h3 className="font-serif text-2xl font-bold text-white">
                {breakdown.selectedPackage
                  ? breakdown.selectedPackage.name
                  : 'Custom Standalone Selection'}
              </h3>
            </div>
            <span className="text-xs font-semibold text-[#A9B7C8]">USD</span>
          </div>

          {/* Separated Fee Buckets */}
          <dl className="space-y-3 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[#A9B7C8]">Monthly recurring fees</dt>
              <dd className="font-semibold text-white tabular-nums">
                {formatUsdFromCents(breakdown.monthlyRecurringCents)}
                <span className="text-xs font-normal text-[#A9B7C8]"> / month</span>
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[#A9B7C8]">One-time &amp; onboarding fees</dt>
              <dd className="font-semibold text-white tabular-nums">
                {formatUsdFromCents(breakdown.oneTimeFeesCents)}
              </dd>
            </div>

            {breakdown.perReturnFeesCents > 0 && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#A9B7C8]">Per-return filing fees</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatUsdFromCents(breakdown.perReturnFeesCents)}
                </dd>
              </div>
            )}

            {breakdown.annualAddOnFeesCents > 0 && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#A9B7C8]">Annual per-year service fees</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatUsdFromCents(breakdown.annualAddOnFeesCents)}
                </dd>
              </div>
            )}

            {breakdown.hourlyFeesCents > 0 && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#A9B7C8]">Estimated hourly consultation fees</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatUsdFromCents(breakdown.hourlyFeesCents)}
                </dd>
              </div>
            )}
          </dl>

          {/* Highlighted First-Month & Annual Totals */}
          <div className="border-y border-[rgba(212,168,67,0.32)] py-4 space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#A9B7C8]">
                  Estimated first-month / initial cost
                </div>
                <div className="text-[11px] text-[#94A3B8]">
                  Includes Month 1 recurring + onboarding &amp; selected non-recurring items
                </div>
              </div>
              <div className="font-serif text-2xl font-bold text-white tabular-nums shrink-0">
                {formatUsdFromCents(breakdown.estimatedFirstMonthCents)}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-3 pt-2 border-t border-[rgba(148,163,184,0.14)]">
              <div>
                <div className="text-xs font-semibold text-[#E1BB60]">
                  Estimated annual engagement cost
                </div>
                <div className="text-[11px] text-[#A9B7C8]">
                  {breakdown.selectedPackage?.billingFrequency === 'monthly'
                    ? `12-month projection (base subscription ${formatUsdFromCents(
                        breakdown.baseAnnualSubscriptionCents
                      )}/yr; ${formatUsdFromCents(
                        breakdown.baseFirstYearWithOnboardingCents
                      )} base first year)`
                    : 'Estimated total for selected filings & services'}
                </div>
              </div>
              <div className="font-serif text-3xl font-bold text-[#E1BB60] tabular-nums shrink-0">
                {formatUsdFromCents(breakdown.estimatedAnnualEngagementCents)}
              </div>
            </div>
          </div>

          {/* Line-Item Audit List */}
          {breakdown.lineItems.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              <div className="text-xs font-semibold text-[#A9B7C8]">Itemized breakdown</div>
              <ul className="space-y-2">
                {breakdown.lineItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 text-xs border-b border-[rgba(148,163,184,0.1)] pb-2 last:border-b-0"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-slate-100 font-medium">{item.label}</div>
                      <div className="text-[11px] text-[#A9B7C8]">{item.unitSummary}</div>
                      {item.note && (
                        <div className="text-[11px] text-[#E1BB60] leading-snug">{item.note}</div>
                      )}
                    </div>
                    <div className="font-semibold tabular-nums shrink-0 text-right">
                      {item.category === 'included' ? (
                        <span className="text-emerald-300">Included</span>
                      ) : item.category === 'review_required' ? (
                        <span className="text-[#E1BB60]">Review</span>
                      ) : (
                        <span className="text-white">{formatUsdFromCents(item.amountCents)}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Safeguard Alerts: Review Flags & Complex Multi-Entity Notice */}
          {(breakdown.flaggedForReviewItems.length > 0 || breakdown.complexMultiEntityFlag) && (
            <div className="rounded-xl border border-[rgba(212,168,67,0.4)] bg-[#06182B]/85 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#E1BB60]">
                <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>Professional Scope Review Required</span>
              </div>
              {breakdown.complexMultiEntityFlag && (
                <p className="text-slate-200 leading-relaxed">
                  Complex multi-entity engagements are scoped individually rather than as automated fixed-price contracts and may exceed $5,000/month.
                </p>
              )}
              {breakdown.flaggedForReviewItems.length > 0 && (
                <p className="text-[#A9B7C8] leading-relaxed">
                  {breakdown.flaggedForReviewItems.length} selected{' '}
                  {breakdown.flaggedForReviewItems.length === 1 ? 'item depends' : 'items depend'} on entity type or signed engagement scope and{' '}
                  {breakdown.flaggedForReviewItems.length === 1 ? 'was' : 'were'} excluded from automatic addition to prevent duplicate billing.
                </p>
              )}
            </div>
          )}

          {/* Primary Consultation CTA */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={onRequestPersonalizedConsultation}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4A843] px-5 py-3.5 text-sm font-bold text-[#06182B] shadow-md shadow-[#D4A843]/15 hover:bg-[#E1BB60] transition-colors whitespace-nowrap"
            >
              <CalendarCheck aria-hidden="true" className="h-4 w-4" />
              <span>Request Personalized Consultation</span>
            </button>

            <div className="flex items-start gap-2 text-[11px] text-[#A9B7C8] leading-relaxed">
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D4A843]" />
              <p>
                No payment is collected here. Do not enter Social Security numbers or sensitive tax records on public forms—sensitive documents are uploaded only inside the authenticated client portal.
              </p>
            </div>
          </div>

          {/* Mandatory Planning Disclaimer */}
          <p className="border-t border-[rgba(148,163,184,0.16)] pt-4 text-xs text-slate-300 leading-relaxed">
            &ldquo;{breakdown.disclaimer}&rdquo;
          </p>
        </aside>
      </div>
    </section>
  );
};
