import type {
  PricingEstimateBreakdown,
  PricingPackageConfig,
  StandaloneServiceItem,
} from './pricingCatalog';

export interface PricingConsultationDraft {
  source: 'package' | 'standalone' | 'estimator';
  title: string;
  summary: string;
  topic?: string;
  prefilledMessage?: string;
  reference?: string;
  engagementScopeSummary?: string;
  estimatedOneTimeDisplay?: string;
  estimatedMonthlyDisplay?: string;
  estimatedAnnualDisplay?: string;
  estimatedTotalCents?: number;
  selectedServices?: string[];
  createdAt: string;
}

const STORAGE_KEY = 'destria_pricing_consultation_draft';

function formatCurrencyCents(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function buildDraftFromPackage(pkg: PricingPackageConfig): PricingConsultationDraft {
  const ref = `PKG-${pkg.id.toUpperCase()}`;
  const priceText = formatCurrencyCents(pkg.startingFeeCents);
  const isMonthly = pkg.billingFrequency === 'monthly';
  return {
    source: 'package',
    title: pkg.name,
    topic: pkg.id === 'plan_individual_essential' ? 'INDIVIDUAL_TAX' : 'BUSINESS_TAX',
    reference: ref,
    engagementScopeSummary: `${pkg.name} — ${pkg.summary}`,
    estimatedOneTimeDisplay: isMonthly ? undefined : priceText,
    estimatedMonthlyDisplay: isMonthly ? `${priceText}/mo` : undefined,
    estimatedAnnualDisplay: isMonthly ? `${formatCurrencyCents(pkg.startingFeeCents * 12)}/yr` : priceText,
    prefilledMessage: `Requesting consultation for the ${pkg.name} engagement (${priceText}).`,
    summary: `Interested in ${pkg.name} (starting at ${priceText}).`,
    estimatedTotalCents: pkg.startingFeeCents,
    createdAt: new Date().toISOString(),
  };
}

export function buildDraftFromStandaloneService(service: StandaloneServiceItem): PricingConsultationDraft {
  const priceText = formatCurrencyCents(service.startingFeeCents);
  return {
    source: 'standalone',
    title: service.name,
    topic: 'BUSINESS_ADVISORY',
    reference: `SVC-${service.id.toUpperCase()}`,
    engagementScopeSummary: `${service.name} (${service.category}) — ${service.description}`,
    estimatedOneTimeDisplay: priceText,
    prefilledMessage: `Requesting scope consultation for ${service.name} (${priceText} ${service.billingUnitLabel}).`,
    summary: `Requesting scope consultation for ${service.name}.`,
    estimatedTotalCents: service.startingFeeCents,
    selectedServices: [service.name],
    createdAt: new Date().toISOString(),
  };
}

export function buildDraftFromEstimator(
  breakdown: PricingEstimateBreakdown,
  selectedNames: string[]
): PricingConsultationDraft {
  const details = selectedNames.length > 0 ? ` with ${selectedNames.join(', ')}` : '';
  const priceText = formatCurrencyCents(breakdown.totalEstimatedCents);
  const isMonthly = breakdown.billingFrequency === 'monthly';
  return {
    source: 'estimator',
    title: `${breakdown.packageName} Custom Estimate`,
    topic: breakdown.packageId === 'plan_individual_essential' ? 'INDIVIDUAL_TAX' : 'BUSINESS_TAX',
    reference: `EST-${Date.now().toString(36).toUpperCase()}`,
    engagementScopeSummary: `${breakdown.packageName}${details}`,
    estimatedOneTimeDisplay: isMonthly ? undefined : priceText,
    estimatedMonthlyDisplay: isMonthly ? `${priceText}/mo` : undefined,
    estimatedAnnualDisplay: isMonthly
      ? `${formatCurrencyCents(breakdown.totalEstimatedCents * 12)}/yr`
      : priceText,
    prefilledMessage: `Custom pricing estimate for ${breakdown.packageName}${details}: ${priceText}.`,
    summary: `Estimated scope for ${breakdown.packageName}${details}: ${priceText}.`,
    estimatedTotalCents: breakdown.totalEstimatedCents,
    selectedServices: selectedNames,
    createdAt: new Date().toISOString(),
  };
}

export function savePricingConsultationDraft(draft: PricingConsultationDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage failure
  }
}

export function readPricingConsultationDraft(): PricingConsultationDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PricingConsultationDraft) : null;
  } catch {
    return null;
  }
}

export function clearPricingConsultationDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
