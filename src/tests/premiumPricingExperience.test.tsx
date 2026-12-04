import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    setCurrentPage: vi.fn(),
    servicePlans: [],
    currentPage: 'pricing',
  }),
}));

import {
  ADDITIONAL_ENGAGEMENT_TERMS,
  ENGAGEMENT_TERMS_SUMMARY,
  PACKAGE_COMPARISON_ROWS,
  PRICING_CATALOG_META,
  PRICING_FAQS,
  PRINCIPAL_PACKAGES,
  PROFESSIONAL_DISCLOSURES,
  STANDALONE_CATEGORIES,
  STANDALONE_SERVICES,
  buildInitialServicePlans,
  calculatePricingEstimate,
  formatUsdFromCents,
} from '../config/pricingCatalog';
import {
  buildDraftFromEstimator,
  buildDraftFromPackage,
  buildDraftFromStandaloneService,
} from '../config/pricingConsultationBridge';
import { PricingPage } from '../components/public/PricingPage';
import { INITIAL_SERVICE_PLANS } from '../data/mockData';

describe('Centralized pricing configuration (Premium Pricing Experience 1.0)', () => {
  it('stores exact revised starting fees as integer cents for all three principal packages', () => {
    const byId = Object.fromEntries(PRINCIPAL_PACKAGES.map((p) => [p.id, p]));
    expect(byId.plan_individual_essential.startingFeeCents).toBe(39_500);
    expect(byId.plan_individual_essential.billingFrequency).toBe('per_return');
    expect(byId.plan_individual_essential.onboardingFeeCents).toBeNull();

    expect(byId.plan_business_advisory.startingFeeCents).toBe(79_500);
    expect(byId.plan_business_advisory.billingFrequency).toBe('monthly');
    expect(byId.plan_business_advisory.onboardingFeeCents).toBe(49_500);
    expect(byId.plan_business_advisory.additionalEntityFeeCents).toBe(39_500);
    expect(byId.plan_business_advisory.isPopular).toBe(true);

    expect(byId.plan_premium_family_office.startingFeeCents).toBe(249_500);
    expect(byId.plan_premium_family_office.billingFrequency).toBe('monthly');
    expect(byId.plan_premium_family_office.onboardingFeeCents).toBe(149_500);
    expect(byId.plan_premium_family_office.engagementMonths).toBe(12);
  });

  it('syncs INITIAL_SERVICE_PLANS from centralized pricing configuration without outdated rates', () => {
    const built = buildInitialServicePlans();
    expect(INITIAL_SERVICE_PLANS).toEqual(built);
    expect(INITIAL_SERVICE_PLANS.map((p) => p.price)).toEqual([395, 795, 2495]);
  });

  it('includes all 35 listed standalone and add-on services across Categories A through H with exact starting fees', () => {
    expect(STANDALONE_CATEGORIES).toHaveLength(8);
    expect(STANDALONE_SERVICES).toHaveLength(35);

    const expectedFees: Record<string, number> = {
      // Category A
      'Additional state tax return': 9_500,
      'Schedule C — Self-employment': 19_500,
      'Schedule E — Rental property': 17_500,
      'Schedule D — Capital gains': 12_500,
      'Cryptocurrency reporting': 19_500,
      'Amended individual return — Form 1040-X': 39_500,
      // Category B
      'C-Corporation — Form 1120': 129_500,
      'S-Corporation — Form 1120-S': 99_500,
      'Partnership — Form 1065': 99_500,
      'Estate and trust — Form 1041': 99_500,
      // Category C
      'Nonprofit — Form 990-N': 19_500,
      'Nonprofit — Form 990-EZ': 69_500,
      'Nonprofit — Full Form 990': 149_500,
      'Nonprofit formation assistance': 149_500,
      // Category D
      'LLC formation assistance': 49_500,
      'Corporation formation assistance': 79_500,
      'S-Corporation election': 39_500,
      'EIN application assistance': 12_500,
      'Corporate restructuring consultation': 149_500,
      // Category E
      'IRS penalty abatement — Form 843': 49_500,
      'IRS installment agreement assistance': 49_500,
      'Offer in Compromise assistance': 299_500,
      'IRS notice response': 29_500,
      'IRS audit assistance': 149_500,
      // Category F
      'Financial statement preparation': 49_500,
      'Lender-ready financial package': 99_500,
      'Business plan preparation': 149_500,
      'QuickBooks setup': 49_500,
      'Bookkeeping cleanup': 19_500,
      'Payroll setup': 29_500,
      '1099 preparation and filing': 3_500,
      // Category G
      'Business credit consultation': 49_500,
      'Tax strategy consultation': 29_500,
      'Executive business consultation': 39_500,
      // Category H
      'Additional business entity': 39_500,
    };

    const actual = Object.fromEntries(STANDALONE_SERVICES.map((s) => [s.name, s.startingFeeCents]));
    expect(actual).toEqual(expectedFees);
  });

  it('defines all 13 comparison rows, 6 summary terms, 9 additional terms, 3 disclosures, and 13 FAQs', () => {
    expect(PACKAGE_COMPARISON_ROWS).toHaveLength(13);
    expect(ENGAGEMENT_TERMS_SUMMARY).toHaveLength(6);
    expect(ADDITIONAL_ENGAGEMENT_TERMS).toHaveLength(9);
    expect(PROFESSIONAL_DISCLOSURES).toHaveLength(3);
    expect(PRICING_FAQS).toHaveLength(13);
  });
});

describe('Interactive service cost estimator calculation engine', () => {
  const emptyBase = {
    selectedServiceIds: [],
    additionalBusinessEntities: 0,
    additionalStateReturns: 0,
    form1099Count: 0,
    bookkeepingCleanupMonths: 0,
    taxStrategyHours: 0,
    executiveConsultHours: 0,
  };

  it('calculates Individual Essential exact base starting fee ($395)', () => {
    const res = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_individual_essential',
    });
    expect(res.perReturnFeesCents).toBe(39_500);
    expect(res.monthlyRecurringCents).toBe(0);
    expect(res.oneTimeFeesCents).toBe(0);
    expect(res.estimatedFirstMonthCents).toBe(39_500);
    expect(res.estimatedAnnualEngagementCents).toBe(39_500);
  });

  it('calculates Business Advisory exact base subscription ($795/mo, $9,540/yr, $10,035 first year with $495 onboarding)', () => {
    const res = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_business_advisory',
    });
    expect(res.monthlyRecurringCents).toBe(79_500);
    expect(res.oneTimeFeesCents).toBe(49_500);
    expect(res.baseAnnualSubscriptionCents).toBe(954_000);
    expect(res.baseFirstYearWithOnboardingCents).toBe(1_003_500);
    expect(res.estimatedFirstMonthCents).toBe(129_000);
    expect(res.estimatedAnnualEngagementCents).toBe(1_003_500);
  });

  it('calculates Business Advisory with 2 additional entities (+$790/mo) and flags complex multi-entity review', () => {
    const res = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_business_advisory',
      additionalBusinessEntities: 2,
      bookkeepingCleanupMonths: 3,
    });
    expect(res.monthlyRecurringCents).toBe(79_500 + 2 * 39_500);
    expect(res.oneTimeFeesCents).toBe(49_500 + 3 * 19_500);
    expect(res.complexMultiEntityFlag).toBe(true);
  });

  it('calculates Premium Family Office exact base subscription ($2,495/mo, $29,940/yr, $31,435 first year with $1,495 onboarding)', () => {
    const res = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_premium_family_office',
    });
    expect(res.monthlyRecurringCents).toBe(249_500);
    expect(res.oneTimeFeesCents).toBe(149_500);
    expect(res.baseAnnualSubscriptionCents).toBe(2_994_000);
    expect(res.baseFirstYearWithOnboardingCents).toBe(3_143_500);
    expect(res.estimatedFirstMonthCents).toBe(399_000);
    expect(res.estimatedAnnualEngagementCents).toBe(3_143_500);
  });

  it('prevents duplicate charges for included services and flags scope-dependent items for review', () => {
    // Under Premium Family Office, tax strategy & executive consultations are included ($0 added)
    const pfo = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_premium_family_office',
      taxStrategyHours: 4,
      executiveConsultHours: 2,
      selectedServiceIds: ['svc_form_1120s'],
    });
    expect(pfo.hourlyFeesCents).toBe(0);
    expect(pfo.perReturnFeesCents).toBe(0);
    expect(pfo.includedZeroChargeItems).toHaveLength(2);
    expect(pfo.flaggedForReviewItems.some((item) => item.id === 'svc_form_1120s')).toBe(true);

    // Under Business Advisory, Form 1120-S and QuickBooks setup are flagged for professional review (not double-charged)
    const ba = calculatePricingEstimate({
      ...emptyBase,
      selectedPackageId: 'plan_business_advisory',
      selectedServiceIds: ['svc_form_1120s', 'svc_quickbooks_setup'],
    });
    expect(ba.perReturnFeesCents).toBe(0);
    expect(ba.oneTimeFeesCents).toBe(49_500); // onboarding only
    expect(ba.flaggedForReviewItems).toHaveLength(2);
  });

  it('separates recurring, one-time, per-return, annual, and hourly fees cleanly for standalone selections', () => {
    const res = calculatePricingEstimate({
      selectedPackageId: null,
      selectedServiceIds: ['svc_irs_penalty_abatement', 'svc_llc_formation', 'svc_schedule_c'],
      additionalBusinessEntities: 1,
      additionalStateReturns: 2,
      form1099Count: 10,
      bookkeepingCleanupMonths: 2,
      taxStrategyHours: 2,
      executiveConsultHours: 1,
    });
    expect(res.monthlyRecurringCents).toBe(39_500);
    expect(res.oneTimeFeesCents).toBe(49_500 + 10 * 3_500 + 2 * 19_500);
    expect(res.perReturnFeesCents).toBe(19_500 + 2 * 9_500);
    expect(res.annualAddOnFeesCents).toBe(49_500);
    expect(res.hourlyFeesCents).toBe(2 * 29_500 + 39_500);
  });
});

describe('Consultation bridge payloads', () => {
  it('builds non-sensitive consultation drafts within the 1000-char backend message limit', () => {
    const pkgDraft = buildDraftFromPackage(PRINCIPAL_PACKAGES[1]);
    expect(pkgDraft.topic).toBe('BUSINESS_TAX');
    expect(pkgDraft.reference).toMatch(/^EST-/);
    expect(pkgDraft.prefilledMessage).toContain('Business Advisory');
    expect(pkgDraft.prefilledMessage.length).toBeLessThanOrEqual(1000);

    const svcDraft = buildDraftFromStandaloneService(
      STANDALONE_SERVICES.find((s) => s.id === 'svc_irs_notice')!
    );
    expect(svcDraft.topic).toBe('IRS_NOTICE');
    expect(svcDraft.prefilledMessage).toContain('IRS notice response');

    const breakdown = calculatePricingEstimate({
      selectedPackageId: 'plan_premium_family_office',
      selectedServiceIds: ['svc_irs_audit'],
      additionalBusinessEntities: 1,
      additionalStateReturns: 0,
      form1099Count: 0,
      bookkeepingCleanupMonths: 0,
      taxStrategyHours: 0,
      executiveConsultHours: 0,
    });
    const estDraft = buildDraftFromEstimator(breakdown, ['IRS audit assistance']);
    expect(estDraft.prefilledMessage).toContain('Premium Family Office');
    expect(estDraft.prefilledMessage.length).toBeLessThanOrEqual(1000);
  });
});

describe('PricingPage rendered output, compliance disclosures, and pricing accuracy', () => {
  it('renders all required sections, exact approved prices, mandatory disclaimers, and zero outdated or internal reference prices', () => {
    const html = renderToStaticMarkup(<PricingPage />);

    // Hero copy & CTAs
    expect(html).toContain('Expert Financial Solutions.');
    expect(html).toContain('Transparent Pricing.');
    expect(html).toContain('Explore Our Plans');
    expect(html).toContain('Schedule a Consultation');

    // Revised principal starting prices
    expect(html).toContain(formatUsdFromCents(39_500));
    expect(html).toContain(formatUsdFromCents(79_500));
    expect(html).toContain(formatUsdFromCents(249_500));
    expect(html).toContain('Most Popular');

    // Package CTAs & disclosures
    expect(html).toContain('Get Started');
    expect(html).toContain('View Included Services');
    expect(html).toContain('Start Business Advisory');
    expect(html).toContain('Schedule a Business Consultation');
    expect(html).toContain('Request Private Consultation');
    expect(html).toContain('Explore Executive Advisory');
    expect(html).toContain('Desmond Hinds');
    expect(html).toContain('outsourced advisory service');

    // Mandatory planning disclaimer verbatim
    expect(html).toContain(PRICING_CATALOG_META.planningDisclaimer);

    // All 13 FAQ questions present
    for (const faq of PRICING_FAQS) {
      expect(html).toContain(faq.question);
    }

    // No outdated public package prices or internal market reference ranges
    expect(html).not.toContain('$250/return');
    expect(html).not.toContain('$199/month');
    expect(html).not.toContain('$499/month');
    expect(html).not.toContain('$618');
    expect(html).not.toContain('$1,398');
    expect(html).not.toMatch(/unlimited bookkeeping|unlimited entities|unlimited filings|unlimited consultations/i);

    // No payment card, SSN, or file upload inputs
    expect(html).not.toMatch(/<input[^>]*(card|ssn|social|tax-id|ein|type="file")/i);
    expect(html).not.toMatch(/card number|4242|type="file"/i);
  });
});
