/**
 * Consultation Bridge for Pricing Experience -> Existing ConsultationRequestForm
 *
 * Passes non-sensitive planning selections (package, standalone services, estimated totals,
 * topic category, and a planning reference ID) via sessionStorage into the existing
 * consultation request workflow without creating a duplicate system or collecting PII/SSNs.
 */

import {
  formatUsdFromCents,
  type ConsultationTopicCode,
  type EstimatorBreakdown,
  type PricingPackageConfig,
  type StandaloneServiceItem,
} from './pricingCatalog';

const DRAFT_STORAGE_KEY = 'destria_pricing_consultation_draft_v1';

export interface PricingConsultationDraft {
  reference: string;
  source: 'package_cta' | 'standalone_service' | 'cost_estimator' | 'general_pricing';
  topic: ConsultationTopicCode;
  selectedPackageName?: string;
  selectedServices: string[];
  estimatedOneTimeDisplay?: string;
  estimatedMonthlyDisplay?: string;
  estimatedAnnualDisplay?: string;
  engagementScopeSummary: string;
  prefilledMessage: string;
  createdAt: string;
}

export function generatePlanningReference(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `EST-${stamp}-${rand}`;
}

export function buildDraftFromPackage(pkg: PricingPackageConfig): PricingConsultationDraft {
  const reference = generatePlanningReference();
  const oneTime = pkg.onboardingFeeCents
    ? `${formatUsdFromCents(pkg.onboardingFeeCents)} onboarding`
    : pkg.billingFrequency === 'per_return'
      ? `Starting at ${formatUsdFromCents(pkg.startingFeeCents)} per return`
      : 'None specified';
  const monthly =
    pkg.billingFrequency === 'monthly'
      ? `Starting at ${formatUsdFromCents(pkg.startingFeeCents)}/month`
      : 'N/A (per filing)';
  const scope = `${pkg.name} (${pkg.engagementPeriod})`;
  const message = [
    `Planning Ref: ${reference}`,
    `Package Interest: ${pkg.name}`,
    `Starting Pricing: Starting at ${formatUsdFromCents(pkg.startingFeeCents)} ${pkg.billingLabel}`,
    pkg.onboardingFeeCents ? `Onboarding Fee: ${formatUsdFromCents(pkg.onboardingFeeCents)} one-time` : null,
    `Engagement Period: ${pkg.engagementPeriod}`,
    'Please review scope and provide a formal engagement quote.',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 980);

  return {
    reference,
    source: 'package_cta',
    topic: pkg.consultationTopic,
    selectedPackageName: pkg.name,
    selectedServices: [],
    estimatedOneTimeDisplay: oneTime,
    estimatedMonthlyDisplay: monthly,
    engagementScopeSummary: scope,
    prefilledMessage: message,
    createdAt: new Date().toISOString(),
  };
}

export function buildDraftFromStandaloneService(service: StandaloneServiceItem): PricingConsultationDraft {
  const reference = generatePlanningReference();
  const feeLabel = `Starting at ${formatUsdFromCents(service.startingFeeCents)} ${service.billingUnitLabel}`;
  const isMonthly = service.billingFrequency === 'monthly';
  const scope = `Standalone Service: ${service.name}`;
  const message = [
    `Planning Ref: ${reference}`,
    `Requested Service: ${service.name}${service.taxFormNumber ? ` (${service.taxFormNumber})` : ''}`,
    `Listed Starting Fee: ${feeLabel}`,
    'Please review complexity and advise on next steps and engagement scope.',
  ]
    .join('\n')
    .slice(0, 980);

  return {
    reference,
    source: 'standalone_service',
    topic: service.consultationTopic,
    selectedServices: [service.name],
    estimatedOneTimeDisplay: isMonthly ? 'N/A' : feeLabel,
    estimatedMonthlyDisplay: isMonthly ? feeLabel : 'N/A',
    engagementScopeSummary: scope,
    prefilledMessage: message,
    createdAt: new Date().toISOString(),
  };
}

export function buildDraftFromEstimator(
  breakdown: EstimatorBreakdown,
  selectedServiceNames: string[]
): PricingConsultationDraft {
  const reference = generatePlanningReference();
  const topic: ConsultationTopicCode =
    breakdown.selectedPackage?.consultationTopic ??
    (selectedServiceNames.some((n) => /IRS|Offer in Compromise|audit|penalty/i.test(n))
      ? 'IRS_NOTICE'
      : selectedServiceNames.some((n) => /Bookkeeping|QuickBooks|Payroll|Financial/i.test(n))
        ? 'BOOKKEEPING'
        : selectedServiceNames.some((n) => /Corporation|Partnership|LLC|Nonprofit|entity|1099/i.test(n))
          ? 'BUSINESS_TAX'
          : 'TAX_PLANNING');

  const nonRecurringTotal =
    breakdown.oneTimeFeesCents +
    breakdown.perReturnFeesCents +
    breakdown.annualAddOnFeesCents +
    breakdown.hourlyFeesCents;
  const oneTimeDisplay = formatUsdFromCents(nonRecurringTotal);
  const monthlyDisplay =
    breakdown.monthlyRecurringCents > 0
      ? `${formatUsdFromCents(breakdown.monthlyRecurringCents)}/month`
      : '$0/month';
  const annualDisplay = formatUsdFromCents(breakdown.estimatedAnnualEngagementCents);

  const scopeParts: string[] = [];
  if (breakdown.selectedPackage) {
    scopeParts.push(`${breakdown.selectedPackage.name} (${breakdown.selectedPackage.engagementPeriod})`);
  } else {
    scopeParts.push('Standalone / Custom Service Selection');
  }
  if (breakdown.flaggedForReviewItems.length > 0) {
    scopeParts.push(`${breakdown.flaggedForReviewItems.length} item(s) flagged for scope review`);
  }
  if (breakdown.complexMultiEntityFlag) {
    scopeParts.push('Multi-entity custom scoping required');
  }

  const lines = [
    `Planning Ref: ${reference}`,
    `Package: ${breakdown.selectedPackage ? breakdown.selectedPackage.name : 'Standalone Services Only'}`,
    selectedServiceNames.length > 0
      ? `Selected Add-Ons/Services: ${selectedServiceNames.slice(0, 8).join(', ')}${selectedServiceNames.length > 8 ? ` (+${selectedServiceNames.length - 8} more)` : ''}`
      : null,
    `Estimated Non-Recurring/First-Filing Fees: ${oneTimeDisplay}`,
    `Estimated Monthly Recurring Fees: ${monthlyDisplay}`,
    `Estimated First-Year / Annual Planning Total: ${annualDisplay}`,
    breakdown.flaggedForReviewItems.length > 0
      ? `Items Flagged for Scope Review: ${breakdown.flaggedForReviewItems.map((i) => i.label).slice(0, 4).join('; ')}`
      : null,
    'Estimate is for planning purposes only; requesting professional scope review.',
  ].filter(Boolean);

  return {
    reference,
    source: 'cost_estimator',
    topic,
    selectedPackageName: breakdown.selectedPackage?.name,
    selectedServices: selectedServiceNames,
    estimatedOneTimeDisplay: oneTimeDisplay,
    estimatedMonthlyDisplay: monthlyDisplay,
    estimatedAnnualDisplay: annualDisplay,
    engagementScopeSummary: scopeParts.join(' · '),
    prefilledMessage: lines.join('\n').slice(0, 980),
    createdAt: new Date().toISOString(),
  };
}

export function savePricingConsultationDraft(draft: PricingConsultationDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function readPricingConsultationDraft(): PricingConsultationDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PricingConsultationDraft>;
    if (!parsed || typeof parsed.reference !== 'string' || typeof parsed.prefilledMessage !== 'string') {
      return null;
    }
    return parsed as PricingConsultationDraft;
  } catch {
    return null;
  }
}

export function clearPricingConsultationDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
