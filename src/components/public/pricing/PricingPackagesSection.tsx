import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Landmark,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  PRINCIPAL_PACKAGES,
  formatUsdFromCents,
  type PricingPackageConfig,
  type PrincipalPackageId,
} from '../../../config/pricingCatalog';
import { useInViewMotion } from '../home/useInViewMotion';

interface AnimatedPriceCounterProps {
  targetCents: number;
  shouldAnimate: boolean;
}

const AnimatedPriceCounter: React.FC<AnimatedPriceCounterProps> = ({
  targetCents,
  shouldAnimate,
}) => {
  const targetDollars = Math.round(targetCents / 100);
  const [displayDollars, setDisplayDollars] = useState(targetDollars);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    if (!shouldAnimate || hasAnimatedRef.current || typeof window === 'undefined') {
      setDisplayDollars(targetDollars);
      return;
    }
    hasAnimatedRef.current = true;
    const startDollars = Math.round(targetDollars * 0.72);
    const durationMs = 520;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startDollars + (targetDollars - startDollars) * eased);
      setDisplayDollars(current);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplayDollars(targetDollars);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetDollars, shouldAnimate]);

  return <span className="tabular-nums">{formatUsdFromCents(displayDollars * 100)}</span>;
};

interface PricingPackagesSectionProps {
  selectedPackageId: PrincipalPackageId;
  onSelectPackage: (id: PrincipalPackageId) => void;
  onPrimaryAction: (pkg: PricingPackageConfig) => void;
  onSecondaryAction: (pkg: PricingPackageConfig) => void;
}

const PACKAGE_ICONS: Record<PrincipalPackageId, React.ComponentType<{ className?: string }>> = {
  plan_individual_essential: UserCheck,
  plan_business_advisory: Building2,
  plan_premium_family_office: Landmark,
};

export const PricingPackagesSection: React.FC<PricingPackagesSectionProps> = ({
  selectedPackageId,
  onSelectPackage,
  onPrimaryAction,
  onSecondaryAction,
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const { shouldAnimate } = useInViewMotion(sectionRef);

  return (
    <section
      id="pricing-packages"
      ref={sectionRef}
      aria-labelledby="principal-packages-heading"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-16 sm:pt-20 scroll-mt-28"
    >
      <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
        <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
          Principal Engagement Packages
        </p>
        <h2
          id="principal-packages-heading"
          className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]"
        >
          Three Engagement Tiers Built for Clarity and Scope Discipline
        </h2>
        <p className="text-sm sm:text-base text-[#A9B7C8] leading-relaxed">
          All listed fees are starting prices in U.S. dollars. Final pricing depends on filing complexity, entity structure, and your signed engagement agreement.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-7 items-stretch">
        {PRINCIPAL_PACKAGES.map((pkg, index) => {
          const Icon = PACKAGE_ICONS[pkg.id];
          const isSelected = selectedPackageId === pkg.id;
          const isExecutive = pkg.id === 'plan_premium_family_office';

          return (
            <article
              key={pkg.id}
              onClick={() => onSelectPackage(pkg.id)}
              className={`group relative flex flex-col justify-between rounded-2xl p-6 sm:p-8 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 ${
                pkg.isPopular
                  ? 'bg-gradient-to-b from-[#102D4F] to-[#071A2E] border border-[#D4A843] shadow-xl shadow-black/25'
                  : isExecutive
                    ? 'bg-gradient-to-b from-[#0E2847] via-[#0A203A] to-[#06182B] border border-[rgba(212,168,67,0.48)] shadow-lg shadow-black/20'
                    : 'bg-[#0D2745] border border-[rgba(148,163,184,0.22)] hover:border-[rgba(212,168,67,0.5)]'
              } ${
                isSelected ? 'ring-2 ring-[#D4A843]/70 ring-offset-2 ring-offset-[#06182B]' : ''
              } hover:-translate-y-1`}
              style={{
                transitionDelay: `${index * 40}ms`,
              }}
            >
              {/* Subtle animated top border sheen */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#E1BB60]/70 to-transparent transition-opacity duration-300 ${
                  pkg.isPopular || isExecutive || isSelected
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-80'
                }`}
              />

              <div className="space-y-6">
                {/* Header & tasteful tier designation */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#071A2E] border border-[rgba(212,168,67,0.3)] text-[#D4A843] transition-transform duration-200 group-hover:scale-105">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    {pkg.isPopular ? (
                      <span className="text-xs font-bold tracking-wide text-[#E1BB60] border-b border-[#D4A843]/60 pb-0.5">
                        Most Popular
                      </span>
                    ) : isExecutive ? (
                      <span className="text-xs font-semibold tracking-wide text-[#D4A843]">
                        Outsourced Executive Advisory
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#A9B7C8]">
                        Annual Individual Filing
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="font-serif text-2xl font-bold text-white">{pkg.name}</h3>
                    <p className="mt-1 text-xs sm:text-sm text-[#A9B7C8]">{pkg.tagline}</p>
                  </div>
                </div>

                {/* Starting Price Block */}
                <div className="border-y border-[rgba(148,163,184,0.16)] py-5 space-y-1.5">
                  <div className="text-xs font-semibold tracking-wide text-[#D4A843]">
                    Starting at
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-serif text-4xl sm:text-[2.65rem] font-bold tracking-tight text-white">
                      <AnimatedPriceCounter
                        targetCents={pkg.startingFeeCents}
                        shouldAnimate={shouldAnimate}
                      />
                    </span>
                    <span className="text-sm font-medium text-[#A9B7C8]">{pkg.billingLabel}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#A9B7C8] pt-1">
                    <span>{pkg.engagementPeriod}</span>
                    {pkg.onboardingFeeCents !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="tabular-nums">
                          {formatUsdFromCents(pkg.onboardingFeeCents)} onboarding
                        </span>
                      </>
                    )}
                    {pkg.id === 'plan_business_advisory' && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span>1 primary entity</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Target Audience & Summary */}
                <div className="space-y-2.5">
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{pkg.summary}</p>
                  <div className="text-xs text-[#A9B7C8]">
                    <span className="font-semibold text-white">Ideal for: </span>
                    {pkg.targetClients.slice(0, 4).join(', ')}
                    {pkg.targetClients.length > 4 ? `, and ${pkg.targetClients.slice(4).join(', ').toLowerCase()}.` : '.'}
                  </div>
                </div>

                {/* Key Included / Related Services Preview */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-white">
                    {pkg.id === 'plan_individual_essential'
                      ? 'Included services'
                      : 'Included or related services'}
                  </div>
                  <ul className="space-y-2">
                    {pkg.includedServices.slice(0, 6).map((feature) => (
                      <li
                        key={feature}
                        className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-200 leading-snug"
                      >
                        <Check
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A843]"
                        />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  {pkg.includedServices.length > 6 && (
                    <p className="text-xs text-[#A9B7C8] pl-6">
                      + {pkg.includedServices.length - 6} additional services detailed below
                    </p>
                  )}
                </div>

                {/* Concise Package Disclosure */}
                <p className="text-xs text-[#A9B7C8] leading-relaxed border-t border-[rgba(148,163,184,0.14)] pt-4">
                  {pkg.publicDisclosure}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-6 space-y-2.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPackage(pkg.id);
                    onPrimaryAction(pkg);
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 whitespace-nowrap ${
                    pkg.isPopular
                      ? 'bg-[#D4A843] text-[#06182B] hover:bg-[#E1BB60] shadow-md shadow-[#D4A843]/15'
                      : 'bg-[#071A2E] text-white border border-[rgba(212,168,67,0.45)] hover:bg-[#143657] hover:border-[#E1BB60]'
                  }`}
                >
                  <span>{pkg.primaryCtaLabel}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPackage(pkg.id);
                    onSecondaryAction(pkg);
                  }}
                  className="w-full rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-[#E1BB60] transition-colors whitespace-nowrap"
                >
                  {pkg.secondaryCtaLabel}
                </button>

                <p className="text-center text-[11px] text-[#94A3B8]">
                  No online payment · Final scope confirmed after consultation
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

interface PackageDetailsSectionProps {
  activeDetailId: PrincipalPackageId;
  onChangeActiveDetail: (id: PrincipalPackageId) => void;
  onRequestPackage: (pkg: PricingPackageConfig) => void;
  onEstimateWithPackage: (pkg: PricingPackageConfig) => void;
}

/**
 * Sections 4, 5 & 6 — Complete Service Details for Individual Essential,
 * Business Advisory, and Premium Family Office.
 */
export const PackageDetailsSection: React.FC<PackageDetailsSectionProps> = ({
  activeDetailId,
  onChangeActiveDetail,
  onRequestPackage,
  onEstimateWithPackage,
}) => {
  const [expandedAllOnMobile, setExpandedAllOnMobile] = useState<Record<string, boolean>>({
    plan_individual_essential: true,
    plan_business_advisory: true,
    plan_premium_family_office: true,
  });

  const toggleCard = (id: string) => {
    setExpandedAllOnMobile((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      id="pricing-package-details"
      aria-labelledby="package-details-heading"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-20 scroll-mt-28 space-y-10"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[rgba(148,163,184,0.16)] pb-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
            Detailed Service Scope
          </p>
          <h2
            id="package-details-heading"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Package Specifications &amp; Engagement Boundaries
          </h2>
        </div>

        {/* Interactive Focus Switcher */}
        <div
          role="tablist"
          aria-label="Inspect package specifications"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#071A2E] p-1 border border-[rgba(148,163,184,0.18)]"
        >
          {PRINCIPAL_PACKAGES.map((pkg) => {
            const active = activeDetailId === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onChangeActiveDetail(pkg.id);
                  setExpandedAllOnMobile((prev) => ({ ...prev, [pkg.id]: true }));
                }}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#D4A843] text-[#06182B]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {pkg.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* All three full package breakdowns rendered in clean editorial sequence */}
      <div className="space-y-8">
        {PRINCIPAL_PACKAGES.map((pkg, idx) => {
          const isOpen = expandedAllOnMobile[pkg.id] ?? true;
          const isFocused = activeDetailId === pkg.id;
          const sectionNumber = `0${idx + 1}.`;

          return (
            <article
              key={pkg.id}
              id={pkg.detailAnchorId}
              className={`scroll-mt-32 rounded-2xl border transition-colors ${
                isFocused
                  ? 'border-[rgba(212,168,67,0.48)] bg-[#0D2745]'
                  : 'border-[rgba(148,163,184,0.18)] bg-[#0A203A]/85'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8 border-b border-[rgba(148,163,184,0.14)]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#D4A843] font-semibold">
                    <span>{sectionNumber}</span>
                    <span>{pkg.engagementPeriod}</span>
                    {pkg.onboardingFeeCents !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-500">·</span>
                        <span>{formatUsdFromCents(pkg.onboardingFeeCents)} one-time onboarding</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-serif text-2xl sm:text-3xl font-bold text-white">
                    {pkg.name} —{' '}
                    <span className="text-[#E1BB60] tabular-nums">
                      Starting at {formatUsdFromCents(pkg.startingFeeCents)} {pkg.billingLabel}
                    </span>
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => toggleCard(pkg.id)}
                  aria-expanded={isOpen}
                  aria-controls={`${pkg.detailAnchorId}-body`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#071A2E] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/50 hover:text-white whitespace-nowrap shrink-0"
                >
                  <span>{isOpen ? 'Hide Details' : 'Expand Details'}</span>
                  {isOpen ? (
                    <ChevronUp aria-hidden="true" className="h-4 w-4 text-[#D4A843]" />
                  ) : (
                    <ChevronDown aria-hidden="true" className="h-4 w-4 text-[#D4A843]" />
                  )}
                </button>
              </div>

              {isOpen && (
                <div
                  id={`${pkg.detailAnchorId}-body`}
                  className="px-6 py-6 sm:px-8 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8"
                >
                  {/* Column 1: Target Clients & Scope Notes */}
                  <div className="lg:col-span-4 space-y-6">
                    <div>
                      <h4 className="text-xs font-semibold tracking-wide text-[#D4A843] mb-3">
                        Target Clients
                      </h4>
                      <ul className="space-y-2 text-sm text-slate-200">
                        {pkg.targetClients.map((client) => (
                          <li key={client} className="flex items-start gap-2.5">
                            <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#D4A843] shrink-0" />
                            <span>{client}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {pkg.executiveAccessNote && (
                      <div className="border-t border-[rgba(148,163,184,0.16)] pt-4 space-y-1.5">
                        <h4 className="text-xs font-semibold tracking-wide text-[#E1BB60]">
                          Executive Access
                        </h4>
                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                          {pkg.executiveAccessNote}
                        </p>
                      </div>
                    )}

                    {pkg.outsourcedAdvisoryNote && (
                      <div className="border-t border-[rgba(148,163,184,0.16)] pt-4 space-y-1.5">
                        <h4 className="text-xs font-semibold tracking-wide text-slate-200">
                          Service Structure Disclosure
                        </h4>
                        <p className="text-xs sm:text-sm text-[#A9B7C8] leading-relaxed">
                          {pkg.outsourcedAdvisoryNote}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Column 2: Full Included Services */}
                  <div className="lg:col-span-5 lg:border-x lg:border-[rgba(148,163,184,0.14)] lg:px-8 space-y-4">
                    <h4 className="text-xs font-semibold tracking-wide text-[#D4A843]">
                      {pkg.id === 'plan_individual_essential'
                        ? 'Included Services'
                        : 'Included or Related Services'}
                    </h4>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 text-sm text-slate-100">
                      {pkg.includedServices.map((service) => (
                        <li key={service} className="flex items-start gap-2.5 leading-snug">
                          <Check
                            aria-hidden="true"
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A843]"
                          />
                          <span>{service}</span>
                        </li>
                      ))}
                    </ul>
                    {pkg.serviceScopeNote && (
                      <p className="text-xs text-[#A9B7C8] leading-relaxed pt-2 border-t border-[rgba(148,163,184,0.14)]">
                        {pkg.serviceScopeNote}
                      </p>
                    )}
                  </div>

                  {/* Column 3: Engagement Terms & CTAs */}
                  <div className="lg:col-span-3 flex flex-col justify-between space-y-6">
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold tracking-wide text-[#D4A843]">
                        Engagement Terms
                      </h4>
                      <ul className="space-y-2 text-xs sm:text-sm text-[#A9B7C8] leading-relaxed">
                        {pkg.engagementTerms.map((term) => (
                          <li key={term} className="flex items-start gap-2">
                            <ShieldCheck
                              aria-hidden="true"
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D4A843]"
                            />
                            <span>{term}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => onRequestPackage(pkg)}
                        className="w-full rounded-xl bg-[#D4A843] px-4 py-3 text-xs font-bold text-[#06182B] hover:bg-[#E1BB60] transition-colors whitespace-nowrap"
                      >
                        {pkg.primaryCtaLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEstimateWithPackage(pkg)}
                        className="w-full rounded-xl border border-[rgba(212,168,67,0.4)] bg-[#071A2E] px-4 py-2.5 text-xs font-semibold text-white hover:border-[#E1BB60] hover:bg-[#143657] transition-colors whitespace-nowrap"
                      >
                        Customize in Estimator
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
