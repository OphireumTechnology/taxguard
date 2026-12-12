/**
 * Centralized Public Pricing Configuration & Estimator Engine
 * Destria Tax Services, LLC — Premium Pricing Experience 1.0
 *
 * Single authoritative source for public package pricing, standalone services,
 * engagement terms, conditional inclusion rules, and planning-estimate calculations.
 * All monetary amounts are stored as exact integer cents (USD).
 *
 * NOTE: Internal standalone market-value reference ranges are intentionally excluded
 * from public website exports so they cannot be published as official Destria fees
 * or implied customer savings.
 */

import type { ServicePlan } from '../types';

export type PricingCurrency = 'USD';

export type BillingFrequency =
  | 'per_return'
  | 'monthly'
  | 'one_time'
  | 'per_year'
  | 'per_month_cleaned'
  | 'per_form'
  | 'per_hour';

export type PrincipalPackageId =
  | 'plan_individual_essential'
  | 'plan_business_advisory'
  | 'plan_premium_family_office';

export type ServiceCategoryCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export type ConsultationTopicCode =
  | 'INDIVIDUAL_TAX'
  | 'BUSINESS_TAX'
  | 'TAX_PLANNING'
  | 'BOOKKEEPING'
  | 'IRS_NOTICE'
  | 'OTHER';

export type InclusionBehavior = 'separate' | 'included' | 'review_required';

export interface PricingPackageConfig {
  readonly id: PrincipalPackageId;
  readonly slug: 'individual-essential' | 'business-advisory' | 'premium-family-office';
  readonly name: string;
  readonly tagline: string;
  readonly startingFeeCents: number;
  readonly currency: PricingCurrency;
  readonly billingFrequency: 'per_return' | 'monthly';
  readonly billingLabel: string;
  readonly onboardingFeeCents: number | null;
  readonly additionalEntityFeeCents: number | null;
  readonly engagementPeriod: string;
  readonly engagementMonths: number | null;
  readonly isPopular: boolean;
  readonly badgeLabel?: string;
  readonly consultationTopic: ConsultationTopicCode;
  readonly summary: string;
  readonly targetClients: readonly string[];
  readonly includedServices: readonly string[];
  readonly serviceScopeNote?: string;
  readonly executiveAccessNote?: string;
  readonly outsourcedAdvisoryNote?: string;
  readonly publicDisclosure: string;
  readonly engagementTerms: readonly string[];
  readonly primaryCtaLabel: string;
  readonly secondaryCtaLabel: string;
  readonly detailAnchorId: string;
}

export interface StandaloneServiceCategory {
  readonly code: ServiceCategoryCode;
  readonly id: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly description: string;
  readonly defaultTopic: ConsultationTopicCode;
}

export interface StandaloneServiceItem {
  readonly id: string;
  readonly categoryCode: ServiceCategoryCode;
  readonly name: string;
  readonly startingFeeCents: number;
  readonly currency: PricingCurrency;
  readonly billingFrequency: BillingFrequency;
  readonly billingUnitLabel: string;
  readonly taxFormNumber?: string;
  readonly description: string;
  readonly scopeDetail: string;
  readonly consultationTopic: ConsultationTopicCode;
  readonly estimatorQuantityKind?: 'entities' | 'states' | 'forms_1099' | 'cleanup_months' | 'tax_strategy_hours' | 'executive_hours';
  readonly inclusionByPackage: Readonly<Record<PrincipalPackageId, { behavior: InclusionBehavior; reason?: string }>>;
}

export interface PackageComparisonRow {
  readonly id: string;
  readonly category: string;
  readonly tooltip: string;
  readonly expandedDetail: string;
  readonly individualEssential: { label: string; included: boolean; emphasis?: 'included' | 'scoped' | 'addon' | 'none' };
  readonly businessAdvisory: { label: string; included: boolean; emphasis?: 'included' | 'scoped' | 'addon' | 'none' };
  readonly premiumFamilyOffice: { label: string; included: boolean; emphasis?: 'included' | 'scoped' | 'addon' | 'none' };
}

export interface PricingFaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

export const PRICING_CATALOG_META = {
  version: '2026.1-proposed',
  effectiveDate: null as string | null,
  effectiveStatusLabel: 'Subject to formal engagement approval',
  currency: 'USD' as PricingCurrency,
  planningDisclaimer:
    'This estimate is for planning purposes only. Final pricing is subject to professional review, service complexity and the signed engagement agreement.',
  seo: {
    title: 'Tax Preparation & Business Advisory Pricing | Destria Tax Services',
    description:
      'Explore transparent starting prices for individual tax preparation, business advisory, bookkeeping, corporate tax services and premium family office advisory at Destria Tax Services.',
    canonicalUrl: 'https://destriataxservices.com/pricing',
  },
} as const;

export const PRINCIPAL_PACKAGES: readonly PricingPackageConfig[] = [
  {
    id: 'plan_individual_essential',
    slug: 'individual-essential',
    name: 'Individual Essential',
    tagline: 'Precision personal tax preparation & IRS compliance',
    startingFeeCents: 39_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingLabel: 'per return',
    onboardingFeeCents: null,
    additionalEntityFeeCents: null,
    engagementPeriod: 'Per filing',
    engagementMonths: null,
    isPopular: false,
    consultationTopic: 'INDIVIDUAL_TAX',
    summary:
      'Comprehensive federal and state individual tax return preparation supported by encrypted digital document custody, IRS transcript review, and year-round portal access.',
    targetClients: [
      'W-2 employees',
      'Homeowners',
      'Retirees',
      'Individuals and families',
      'Clients requiring standard annual tax preparation',
    ],
    includedServices: [
      'Federal Form 1040 preparation',
      'State individual tax return preparation',
      'W-2 and standard 1099 processing',
      'Encrypted document upload',
      'Secure digital document vault',
      'Secure messaging with an assigned tax professional',
      'IRS transcript review and analysis',
      'Year-round client portal access',
      'Complete tax return package',
      'Strategic tax review',
    ],
    publicDisclosure:
      'Complex returns involving self-employment, rental properties, cryptocurrency, capital gains or multiple states may require additional fees.',
    engagementTerms: [
      'Starting at $395 per filing.',
      'Engagement period: Per filing.',
      'Complex returns involving Schedule C, Schedule E, Schedule D, digital assets, or additional states are quoted separately.',
      'Out-of-scope services and prior-year amendments are billed separately.',
      'Final engagement scope and fees require professional review.',
    ],
    primaryCtaLabel: 'Get Started',
    secondaryCtaLabel: 'View Included Services',
    detailAnchorId: 'detail-individual-essential',
  },
  {
    id: 'plan_business_advisory',
    slug: 'business-advisory',
    name: 'Business Advisory',
    tagline: 'Ongoing business accounting, bookkeeping & tax strategy',
    startingFeeCents: 79_500,
    currency: 'USD',
    billingFrequency: 'monthly',
    billingLabel: '/ month',
    onboardingFeeCents: 49_500,
    additionalEntityFeeCents: 39_500,
    engagementPeriod: '12 months',
    engagementMonths: 12,
    isPopular: true,
    badgeLabel: 'Most Popular',
    consultationTopic: 'BUSINESS_TAX',
    summary:
      'Structured annual business tax preparation, monthly bookkeeping and reconciliation, quarterly estimated tax planning, and dedicated strategist oversight for one primary business entity.',
    targetClients: [
      'Limited Liability Companies',
      'S-Corporations',
      'Partnerships',
      'Startups',
      'Entrepreneurs',
      'Growing businesses',
      'Business owners requiring ongoing tax and accounting support',
    ],
    includedServices: [
      'Annual business tax preparation',
      'S-Corporation Form 1120-S preparation',
      'Partnership Form 1065 preparation',
      'Schedule C preparation, where applicable',
      'Monthly bookkeeping',
      'Monthly account reconciliation',
      'Quarterly estimated tax calculations',
      'QuickBooks Online or Xero integration',
      'Payroll tax compliance support',
      '1099 vendor filing support',
      'Multi-state tax preparation support',
      'Priority professional support',
      'Dedicated tax strategist',
    ],
    serviceScopeNote:
      "The applicable services and filing obligations must be determined by the client's entity type and signed engagement scope.",
    publicDisclosure:
      'Base subscription covers one primary business entity under a 12-month engagement with a $495 one-time business onboarding fee. Additional business entities start at $395/month.',
    engagementTerms: [
      'Starting monthly subscription: $795.',
      'One-time business onboarding fee: $495.',
      'Base subscription covers one primary business entity.',
      'Additional business entities start at $395/month.',
      'Twelve-month engagement.',
      'Bookkeeping transaction limits must be defined in the engagement letter.',
      'Out-of-scope services are billed separately.',
    ],
    primaryCtaLabel: 'Start Business Advisory',
    secondaryCtaLabel: 'Schedule a Business Consultation',
    detailAnchorId: 'detail-business-advisory',
  },
  {
    id: 'plan_premium_family_office',
    slug: 'premium-family-office',
    name: 'Premium Family Office',
    tagline: 'Executive multi-entity advisory & legacy stewardship',
    startingFeeCents: 249_500,
    currency: 'USD',
    billingFrequency: 'monthly',
    billingLabel: '/ month',
    onboardingFeeCents: 149_500,
    additionalEntityFeeCents: 39_500,
    engagementPeriod: '12 months',
    engagementMonths: 12,
    isPopular: false,
    badgeLabel: 'Executive Advisory',
    consultationTopic: 'TAX_PLANNING',
    summary:
      'Outsourced executive-level tax planning, multi-entity advisory coordination, custom monthly management reporting, and direct founder and senior reviewer collaboration.',
    targetClients: [
      'High-net-worth families',
      'Executives',
      'Multi-entity business owners',
      'Entrepreneurs with complex financial structures',
      'Investors',
      'Families focused on long-term legacy planning',
    ],
    includedServices: [
      'Complex individual tax preparation',
      'Multi-entity corporate tax preparation',
      'Proactive year-round tax planning',
      'Estate planning coordination with legal specialists',
      'Trust advisory and coordination',
      'Asset protection consultation and coordination',
      'Corporate structuring',
      'Credit and identity protection guidance',
      'Executive advisory',
      'Founder and senior reviewer access',
      'Custom monthly management reports',
      'Monthly executive briefings',
      'Priority concierge support',
      'Customized multi-entity advisory',
    ],
    executiveAccessNote:
      'Includes access to founder Desmond Hinds and the senior reviewer, subject to the signed engagement scope, business hours and availability.',
    outsourcedAdvisoryNote:
      'Premium Family Office is an outsourced advisory service provided by Destria Tax Services LLC rather than a fully staffed private family office.',
    publicDisclosure:
      'Twelve-month engagement starting at $2,495/month with a $1,495 one-time premium onboarding fee. Complex multi-entity engagements may exceed $5,000/month.',
    engagementTerms: [
      'Starting monthly subscription: $2,495.',
      'One-time premium onboarding fee: $1,495.',
      'Twelve-month engagement.',
      'Customized multi-entity advisory scope.',
      'Additional services quoted separately.',
      'Complex engagements may exceed $5,000/month.',
      'Same-business-day response subject to business hours and availability.',
    ],
    primaryCtaLabel: 'Request Private Consultation',
    secondaryCtaLabel: 'Explore Executive Advisory',
    detailAnchorId: 'detail-premium-family-office',
  },
] as const;

export const STANDALONE_CATEGORIES: readonly StandaloneServiceCategory[] = [
  {
    code: 'A',
    id: 'cat_individual_tax',
    title: 'Individual Tax Services',
    shortTitle: 'Individual Tax',
    description: 'Additional state filings, specialized schedules, digital asset reporting, and amended returns.',
    defaultTopic: 'INDIVIDUAL_TAX',
  },
  {
    code: 'B',
    id: 'cat_corporate_business_tax',
    title: 'Corporate and Business Tax Services',
    shortTitle: 'Corporate & Entity Tax',
    description: 'Federal and state tax return preparation for corporations, partnerships, estates, and trusts.',
    defaultTopic: 'BUSINESS_TAX',
  },
  {
    code: 'C',
    id: 'cat_nonprofit',
    title: 'Nonprofit Services',
    shortTitle: 'Nonprofit',
    description: 'Annual Form 990 series filings and tax-exempt organizational formation assistance.',
    defaultTopic: 'BUSINESS_TAX',
  },
  {
    code: 'D',
    id: 'cat_formation_structuring',
    title: 'Business Formation and Structuring',
    shortTitle: 'Formation & Structuring',
    description: 'Entity formation assistance, S-Corporation elections, EIN registration, and restructuring analysis.',
    defaultTopic: 'BUSINESS_TAX',
  },
  {
    code: 'E',
    id: 'cat_irs_resolution',
    title: 'IRS Resolution and Compliance',
    shortTitle: 'IRS Resolution',
    description: 'Structured responses to IRS notices, penalty abatement requests, payment arrangements, and audit assistance.',
    defaultTopic: 'IRS_NOTICE',
  },
  {
    code: 'F',
    id: 'cat_accounting_reporting',
    title: 'Accounting and Financial Reporting',
    shortTitle: 'Accounting & Reporting',
    description: 'Financial statements, lender packages, bookkeeping cleanup, QuickBooks and payroll setup, and 1099 filings.',
    defaultTopic: 'BOOKKEEPING',
  },
  {
    code: 'G',
    id: 'cat_strategic_advisory',
    title: 'Strategic and Executive Advisory',
    shortTitle: 'Strategic Advisory',
    description: 'Focused consultation sessions for business credit, tax strategy, and executive financial planning.',
    defaultTopic: 'TAX_PLANNING',
  },
  {
    code: 'H',
    id: 'cat_additional_entities',
    title: 'Additional Business Entities',
    shortTitle: 'Additional Entities',
    description: 'Ongoing monthly advisory and accounting coverage for additional operating or holding entities.',
    defaultTopic: 'BUSINESS_TAX',
  },
] as const;

export const STANDALONE_SERVICES: readonly StandaloneServiceItem[] = [
  // Category A — Individual Tax Services (6)
  {
    id: 'svc_additional_state',
    categoryCode: 'A',
    name: 'Additional state tax return',
    startingFeeCents: 9_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per state return',
    taxFormNumber: 'State 1040',
    description: 'Preparation of an additional resident, part-year resident, or nonresident state individual income tax return.',
    scopeDetail: 'Applies when filing obligations extend beyond the single primary state return included in standard individual filing scope.',
    consultationTopic: 'INDIVIDUAL_TAX',
    estimatorQuantityKind: 'states',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Multi-state tax preparation support depends on entity nexus and signed engagement scope.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Individual multi-state filings are scoped within your customized family office agreement.',
      },
    },
  },
  {
    id: 'svc_schedule_c',
    categoryCode: 'A',
    name: 'Schedule C — Self-employment',
    startingFeeCents: 19_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per filing',
    taxFormNumber: 'Schedule C',
    description: 'Profit or loss from business preparation for sole proprietors, freelancers, and single-member LLCs.',
    scopeDetail: 'Includes income reconciliation, deductible business expense classification, and self-employment tax calculation.',
    consultationTopic: 'INDIVIDUAL_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Schedule C preparation is included where applicable as the primary business entity under Business Advisory.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Complex individual schedules are scoped within the customized Premium Family Office engagement.',
      },
    },
  },
  {
    id: 'svc_schedule_e',
    categoryCode: 'A',
    name: 'Schedule E — Rental property',
    startingFeeCents: 17_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per filing',
    taxFormNumber: 'Schedule E',
    description: 'Supplemental income and loss preparation for residential or commercial rental real estate holdings.',
    scopeDetail: 'Covers rental income, operating expenses, depreciation schedules, and passive activity loss tracking.',
    consultationTopic: 'INDIVIDUAL_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Rental property reporting is evaluated inside your customized complex individual tax scope.',
      },
    },
  },
  {
    id: 'svc_schedule_d',
    categoryCode: 'A',
    name: 'Schedule D — Capital gains',
    startingFeeCents: 12_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per filing',
    taxFormNumber: 'Schedule D',
    description: 'Capital gains and losses reporting for brokerage sales, equity compensation, and investment dispositions.',
    scopeDetail: 'Reconciles Form 1099-B statements, cost basis adjustments, short- and long-term holding periods, and loss carryforwards.',
    consultationTopic: 'INDIVIDUAL_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Investment capital gains reporting is scoped within complex individual tax preparation.',
      },
    },
  },
  {
    id: 'svc_crypto_reporting',
    categoryCode: 'A',
    name: 'Cryptocurrency reporting',
    startingFeeCents: 19_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per filing',
    taxFormNumber: 'Form 8949',
    description: 'Digital asset disposition, staking, and exchange transaction reporting aligned with federal rules.',
    scopeDetail: 'Requires structured transaction summaries or reconciled tax reports; high-volume wallet reconciliation is scoped separately.',
    consultationTopic: 'INDIVIDUAL_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Digital asset reporting complexity is reviewed when establishing your customized executive scope.',
      },
    },
  },
  {
    id: 'svc_form_1040x',
    categoryCode: 'A',
    name: 'Amended individual return — Form 1040-X',
    startingFeeCents: 39_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per amended return',
    taxFormNumber: 'Form 1040-X',
    description: 'Preparation of an amended federal individual return to correct previously filed figures or add omitted forms.',
    scopeDetail: 'Includes original-versus-amended variance reconciliation and supporting explanation statements; state amendments quoted separately if needed.',
    consultationTopic: 'INDIVIDUAL_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },

  // Category B — Corporate and Business Tax Services (4)
  {
    id: 'svc_form_1120',
    categoryCode: 'B',
    name: 'C-Corporation — Form 1120',
    startingFeeCents: 129_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 1120',
    description: 'Federal corporate income tax return preparation for C-Corporations with balance sheet and book-to-tax schedules.',
    scopeDetail: 'Includes Schedule L, M-1/M-2 review, depreciation tracking, and applicable corporate tax credit review.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Applicable annual business return coverage depends on your primary entity type and signed engagement scope.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Multi-entity corporate tax returns are scoped individually inside your Premium Family Office engagement.',
      },
    },
  },
  {
    id: 'svc_form_1120s',
    categoryCode: 'B',
    name: 'S-Corporation — Form 1120-S',
    startingFeeCents: 99_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 1120-S',
    description: 'Federal S-Corporation tax return preparation including shareholder Schedule K-1 packages and basis review.',
    scopeDetail: 'Addresses reasonable officer compensation checks, shareholder distributions, and Section 199A QBI reporting.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Included for one primary S-Corporation when designated as your Business Advisory primary entity; extra entities are scoped separately.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Covered according to your customized multi-entity corporate tax schedule.',
      },
    },
  },
  {
    id: 'svc_form_1065',
    categoryCode: 'B',
    name: 'Partnership — Form 1065',
    startingFeeCents: 99_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 1065',
    description: 'Federal partnership and multi-member LLC return preparation with partner capital accounts and Schedule K-1s.',
    scopeDetail: 'Includes tax-basis capital account tracking, guaranteed payments reporting, and allocation review per operating agreement.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Included for one primary partnership when designated as your Business Advisory primary entity; extra entities are scoped separately.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Covered according to your customized multi-entity corporate tax schedule.',
      },
    },
  },
  {
    id: 'svc_form_1041',
    categoryCode: 'B',
    name: 'Estate and trust — Form 1041',
    startingFeeCents: 99_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 1041',
    description: 'Fiduciary income tax return preparation for estates and trusts including beneficiary Schedule K-1 reporting.',
    scopeDetail: 'Coordinated with trust instruments and qualified legal counsel where required; does not include legal drafting.',
    consultationTopic: 'TAX_PLANNING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Fiduciary filing scope is evaluated alongside trust advisory and coordination in Premium Family Office.',
      },
    },
  },

  // Category C — Nonprofit Services (4)
  {
    id: 'svc_form_990n',
    categoryCode: 'C',
    name: 'Nonprofit — Form 990-N',
    startingFeeCents: 19_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 990-N',
    description: 'Annual electronic notice (e-Postcard) preparation for eligible small tax-exempt organizations.',
    scopeDetail: 'Confirms gross receipts eligibility thresholds and maintains active federal exempt-organization filing compliance.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_form_990ez',
    categoryCode: 'C',
    name: 'Nonprofit — Form 990-EZ',
    startingFeeCents: 69_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 990-EZ',
    description: 'Short-form federal information return preparation for mid-sized tax-exempt organizations.',
    scopeDetail: 'Includes required public charity schedules (such as Schedule A and Schedule O) based on financial records.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_form_990',
    categoryCode: 'C',
    name: 'Nonprofit — Full Form 990',
    startingFeeCents: 149_500,
    currency: 'USD',
    billingFrequency: 'per_return',
    billingUnitLabel: 'per return',
    taxFormNumber: 'Form 990',
    description: 'Comprehensive federal Return of Organization Exempt From Income Tax for larger nonprofits and foundations.',
    scopeDetail: 'Covers functional expense allocation, governance disclosures, executive compensation schedules, and public support tests.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_nonprofit_formation',
    categoryCode: 'C',
    name: 'Nonprofit formation assistance',
    startingFeeCents: 149_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    taxFormNumber: 'Form 1023',
    description: 'Administrative and tax-exemption application preparation support for establishing a nonprofit organization.',
    scopeDetail: 'Government filing fees and formal legal drafting by licensed attorneys are separate.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },

  // Category D — Business Formation and Structuring (5)
  {
    id: 'svc_llc_formation',
    categoryCode: 'D',
    name: 'LLC formation assistance',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Administrative setup and tax classification coordination for forming a Limited Liability Company.',
    scopeDetail: 'State government filing fees and attorney-drafted operating agreements are separate.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Entity formation coordination may be evaluated under your customized corporate structuring scope; state fees are separate.',
      },
    },
  },
  {
    id: 'svc_corp_formation',
    categoryCode: 'D',
    name: 'Corporation formation assistance',
    startingFeeCents: 79_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Administrative and tax registration support for establishing a corporate entity structure.',
    scopeDetail: 'State incorporation fees and formal legal drafting of bylaws or shareholder agreements by licensed counsel are separate.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Corporate structuring coordination is evaluated within your customized Premium Family Office scope; state fees are separate.',
      },
    },
  },
  {
    id: 'svc_scorp_election',
    categoryCode: 'D',
    name: 'S-Corporation election',
    startingFeeCents: 39_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    taxFormNumber: 'Form 2553',
    description: 'Eligibility review and Form 2553 election preparation for qualifying LLCs or corporations electing S-Corp tax status.',
    scopeDetail: 'Includes effective-date planning and reasonable compensation framework overview.',
    consultationTopic: 'TAX_PLANNING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'S-Corp election analysis may be scoped within corporate structuring under Premium Family Office.',
      },
    },
  },
  {
    id: 'svc_ein_application',
    categoryCode: 'D',
    name: 'EIN application assistance',
    startingFeeCents: 12_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    taxFormNumber: 'Form SS-4',
    description: 'Preparation and submission support to obtain a federal Employer Identification Number (EIN).',
    scopeDetail: 'Ensures accurate responsible-party and entity classification details on IRS Form SS-4.',
    consultationTopic: 'BUSINESS_TAX',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_corp_restructuring',
    categoryCode: 'D',
    name: 'Corporate restructuring consultation',
    startingFeeCents: 149_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'In-depth tax structuring analysis for multi-entity holding structures, entity conversions, and ownership transitions.',
    scopeDetail: 'Provides tax modeling and coordination roadmap; legal execution documents require licensed corporate counsel.',
    consultationTopic: 'TAX_PLANNING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Corporate structuring advisory is scoped within Premium Family Office; complex transactions are reviewed separately.',
      },
    },
  },

  // Category E — IRS Resolution and Compliance (5)
  {
    id: 'svc_irs_penalty_abatement',
    categoryCode: 'E',
    name: 'IRS penalty abatement — Form 843',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'per_year',
    billingUnitLabel: '/ year',
    taxFormNumber: 'Form 843',
    description: 'Preparation of first-time or reasonable-cause IRS penalty relief requests for qualifying tax periods.',
    scopeDetail: 'Subject to IRS eligibility rules and practitioner authorization; penalty relief approval cannot be guaranteed.',
    consultationTopic: 'IRS_NOTICE',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_irs_installment',
    categoryCode: 'E',
    name: 'IRS installment agreement assistance',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    taxFormNumber: 'Form 9465',
    description: 'Preparation and financial analysis to establish a structured federal payment plan with the IRS.',
    scopeDetail: 'IRS user fees are separate. Representation before the IRS is subject to applicable practitioner eligibility and authorization.',
    consultationTopic: 'IRS_NOTICE',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_irs_oic',
    categoryCode: 'E',
    name: 'Offer in Compromise assistance',
    startingFeeCents: 299_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    taxFormNumber: 'Form 656',
    description: 'Financial disclosure assembly and Offer in Compromise package preparation for qualifying tax resolution cases.',
    scopeDetail: 'IRS application fees are separate; IRS settlement acceptance is strictly determined by the IRS and cannot be guaranteed.',
    consultationTopic: 'IRS_NOTICE',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_irs_notice',
    categoryCode: 'E',
    name: 'IRS notice response',
    startingFeeCents: 29_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Review of IRS or state correspondence notices (such as CP2000) and preparation of a documented written response.',
    scopeDetail: 'Covers notice analysis, transcript verification, and structured response packet; amended returns or formal audits are separate.',
    consultationTopic: 'IRS_NOTICE',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_irs_audit',
    categoryCode: 'E',
    name: 'IRS audit assistance',
    startingFeeCents: 149_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Workpaper organization, substantiation review, and examination support during an IRS or state tax audit.',
    scopeDetail: 'Formal IRS representation is subject to applicable authorization and practitioner eligibility; multi-year exams are quoted separately.',
    consultationTopic: 'IRS_NOTICE',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },

  // Category F — Accounting and Financial Reporting (7)
  {
    id: 'svc_financial_statements',
    categoryCode: 'F',
    name: 'Financial statement preparation',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Preparation of structured income statements, balance sheets, and cash flow summaries from reconciled records.',
    scopeDetail: 'Prepared for internal management and planning use; does not constitute an independent audit or review engagement.',
    consultationTopic: 'BOOKKEEPING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Custom monthly management reports are scoped within Premium Family Office.',
      },
    },
  },
  {
    id: 'svc_lender_package',
    categoryCode: 'F',
    name: 'Lender-ready financial package',
    startingFeeCents: 99_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Organized historical financial statements, debt schedules, and supporting tax documentation formatted for bank underwriting.',
    scopeDetail: 'Supports commercial financing reviews; underwriting decisions rest solely with the lending institution.',
    consultationTopic: 'BOOKKEEPING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_business_plan',
    categoryCode: 'F',
    name: 'Business plan preparation',
    startingFeeCents: 149_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Financial projections, operating assumptions, and structured business plan documentation for strategic growth or financing.',
    scopeDetail: 'Built from management-provided operational inputs and market assumptions.',
    consultationTopic: 'TAX_PLANNING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_quickbooks_setup',
    categoryCode: 'F',
    name: 'QuickBooks setup',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Chart of accounts architecture, bank feed configuration, and opening-balance setup in QuickBooks Online.',
    scopeDetail: 'QuickBooks software subscription fees are billed separately by Intuit.',
    consultationTopic: 'BOOKKEEPING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'QuickBooks Online or Xero integration is included within Business Advisory onboarding; full chart rebuilds are reviewed in scope.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Accounting software integration is reviewed during Premium Family Office onboarding.',
      },
    },
  },
  {
    id: 'svc_bookkeeping_cleanup',
    categoryCode: 'F',
    name: 'Bookkeeping cleanup',
    startingFeeCents: 19_500,
    currency: 'USD',
    billingFrequency: 'per_month_cleaned',
    billingUnitLabel: '/ month cleaned up',
    description: 'Historical catch-up categorization, bank and credit card reconciliation, and prior-period ledger correction.',
    scopeDetail: 'Priced per historical month requiring cleanup; transaction volume thresholds are verified during review.',
    consultationTopic: 'BOOKKEEPING',
    estimatorQuantityKind: 'cleanup_months',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_payroll_setup',
    categoryCode: 'F',
    name: 'Payroll setup',
    startingFeeCents: 29_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Initial payroll provider configuration, tax withholding account alignment, and officer/employee schedule setup.',
    scopeDetail: 'Third-party payroll software subscriptions are separate.',
    consultationTopic: 'BOOKKEEPING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Payroll tax compliance support is included in Business Advisory; initial payroll platform setup is reviewed in onboarding.',
      },
      plan_premium_family_office: { behavior: 'separate' },
    },
  },
  {
    id: 'svc_1099_filing',
    categoryCode: 'F',
    name: '1099 preparation and filing',
    startingFeeCents: 3_500,
    currency: 'USD',
    billingFrequency: 'per_form',
    billingUnitLabel: '/ form',
    taxFormNumber: 'Form 1099',
    description: 'Preparation and electronic submission of Form 1099-NEC or 1099-MISC contractor statements.',
    scopeDetail: 'Requires verified W-9 vendor details and reconciled annual contractor payment totals.',
    consultationTopic: 'BUSINESS_TAX',
    estimatorQuantityKind: 'forms_1099',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: '1099 vendor filing support is scoped with Business Advisory; exact form volume limits are defined in the engagement letter.',
      },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Vendor 1099 volume is scoped within your customized Premium Family Office engagement.',
      },
    },
  },

  // Category G — Strategic and Executive Advisory (3)
  {
    id: 'svc_business_credit_consult',
    categoryCode: 'G',
    name: 'Business credit consultation',
    startingFeeCents: 49_500,
    currency: 'USD',
    billingFrequency: 'one_time',
    billingUnitLabel: 'one-time',
    description: 'Advisory review of business credit readiness, commercial compliance profiles, and financial presentation.',
    scopeDetail: 'Advisory guidance only; Destria Tax Services does not perform regulated credit repair services.',
    consultationTopic: 'TAX_PLANNING',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Credit and identity protection guidance is coordinated inside Premium Family Office scope.',
      },
    },
  },
  {
    id: 'svc_tax_strategy_consult',
    categoryCode: 'G',
    name: 'Tax strategy consultation',
    startingFeeCents: 29_500,
    currency: 'USD',
    billingFrequency: 'per_hour',
    billingUnitLabel: '/ hour',
    description: 'Dedicated hourly consultation with a tax strategist covering entity optimization, deductions, and estimated planning.',
    scopeDetail: 'Billed hourly for standalone advisory engagements; written modeling deliverables are scoped separately if requested.',
    consultationTopic: 'TAX_PLANNING',
    estimatorQuantityKind: 'tax_strategy_hours',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: {
        behavior: 'review_required',
        reason: 'Dedicated tax strategist access is included within your Business Advisory engagement scope.',
      },
      plan_premium_family_office: {
        behavior: 'included',
        reason: 'Proactive year-round tax planning is included within Premium Family Office engagement scope.',
      },
    },
  },
  {
    id: 'svc_executive_business_consult',
    categoryCode: 'G',
    name: 'Executive business consultation',
    startingFeeCents: 39_500,
    currency: 'USD',
    billingFrequency: 'per_hour',
    billingUnitLabel: '/ hour',
    description: 'Senior executive financial advisory session addressing multi-entity strategy, capital planning, and leadership priorities.',
    scopeDetail: 'Subject to executive availability; legal or investment counsel is coordinated with licensed specialists.',
    consultationTopic: 'TAX_PLANNING',
    estimatorQuantityKind: 'executive_hours',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'included',
        reason: 'Executive advisory and founder/senior reviewer access are included within Premium Family Office scope.',
      },
    },
  },

  // Category H — Additional Business Entities (1)
  {
    id: 'svc_additional_entity',
    categoryCode: 'H',
    name: 'Additional business entity',
    startingFeeCents: 39_500,
    currency: 'USD',
    billingFrequency: 'monthly',
    billingUnitLabel: '/ month',
    description: 'Monthly accounting, tax coordination, and advisory coverage for each additional LLC, S-Corp, or partnership.',
    scopeDetail: 'Applies beyond the single primary business entity covered in Business Advisory; transaction limits defined per entity.',
    consultationTopic: 'BUSINESS_TAX',
    estimatorQuantityKind: 'entities',
    inclusionByPackage: {
      plan_individual_essential: { behavior: 'separate' },
      plan_business_advisory: { behavior: 'separate' },
      plan_premium_family_office: {
        behavior: 'review_required',
        reason: 'Multi-entity scope is customized under Premium Family Office; complex multi-entity engagements may exceed $5,000/month.',
      },
    },
  },
] as const;

export const PACKAGE_COMPARISON_ROWS: readonly PackageComparisonRow[] = [
  {
    id: 'cmp_starting_price',
    category: 'Starting price',
    tooltip: 'Published starting fees in USD prior to professional scope review.',
    expandedDetail: 'Final pricing depends on entity complexity, transaction volume, filing jurisdictions, and the signed engagement letter.',
    individualEssential: { label: 'Starting at $395/return', included: true, emphasis: 'included' },
    businessAdvisory: { label: 'Starting at $795/month', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Starting at $2,495/month', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_individual_tax',
    category: 'Individual tax preparation',
    tooltip: 'Federal Form 1040 and state individual income tax return preparation.',
    expandedDetail: 'Individual Essential covers standard annual personal returns; complex schedules or standalone personal returns alongside Business Advisory are separately scoped.',
    individualEssential: { label: 'Included within scope', included: true, emphasis: 'included' },
    businessAdvisory: { label: 'Separately scoped', included: false, emphasis: 'scoped' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_business_tax',
    category: 'Business tax preparation',
    tooltip: 'Annual federal and state entity returns such as Form 1120-S, Form 1065, or Schedule C.',
    expandedDetail: 'Business Advisory covers one applicable primary entity as defined by entity type and engagement letter. Additional entities start at $395/month.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Applicable primary entity', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_bookkeeping',
    category: 'Monthly bookkeeping',
    tooltip: 'Recurring monthly transaction categorization and bank/account reconciliation.',
    expandedDetail: 'Included within transaction volume limits defined in the signed engagement letter. Historical catch-up cleanup is billed separately at $195/month cleaned up.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Included within limits', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_quarterly_planning',
    category: 'Quarterly tax planning',
    tooltip: 'Quarterly estimated tax calculations and proactive projection checkpoints.',
    expandedDetail: 'Helps reduce underpayment surprises and aligns quarterly federal and state estimated payments with current operating results.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Included within scope', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_client_portal',
    category: 'Secure client portal',
    tooltip: 'Encrypted document upload, digital vault custody, and secure messaging.',
    expandedDetail: 'Every package includes encrypted portal access for document custody, engagement tracking, and confidential advisor communication.',
    individualEssential: { label: 'Included', included: true, emphasis: 'included' },
    businessAdvisory: { label: 'Included', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Included', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_tax_strategist',
    category: 'Dedicated tax strategist',
    tooltip: 'Ongoing access to a dedicated tax advisor familiar with your financial structure.',
    expandedDetail: 'Included in Business Advisory and Premium Family Office; available as a separately scoped hourly consultation ($295/hour) for individual clients.',
    individualEssential: { label: 'Separately scoped', included: false, emphasis: 'scoped' },
    businessAdvisory: { label: 'Included', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Included', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_corp_structuring',
    category: 'Corporate structuring',
    tooltip: 'Entity classification, S-Corporation election planning, and multi-entity holding structures.',
    expandedDetail: 'Customized for multi-entity owners in Premium Family Office; available separately or as an add-on consultation for other tiers.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Separately scoped', included: false, emphasis: 'scoped' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_estate_trust',
    category: 'Estate and trust coordination',
    tooltip: 'Tax coordination with qualified legal counsel for estate and trust structures.',
    expandedDetail: 'Destria coordinates tax strategy and fiduciary filings alongside appropriately licensed estate attorneys; legal document drafting is handled by licensed legal counsel.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Separately scoped', included: false, emphasis: 'scoped' },
    premiumFamilyOffice: { label: 'Customized', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_executive_advisory',
    category: 'Executive advisory',
    tooltip: 'Monthly executive briefings, custom management reports, and founder/senior reviewer access.',
    expandedDetail: 'Includes access to founder Desmond Hinds and the senior reviewer under Premium Family Office, subject to signed scope, business hours, and availability.',
    individualEssential: { label: 'Add-on', included: false, emphasis: 'addon' },
    businessAdvisory: { label: 'Separately scoped', included: false, emphasis: 'scoped' },
    premiumFamilyOffice: { label: 'Included within scope', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_concierge',
    category: 'Priority concierge support',
    tooltip: 'Elevated responsiveness and structured support channels.',
    expandedDetail: 'Business Advisory includes priority professional support. Premium Family Office includes concierge support with same-business-day response subject to business hours and availability.',
    individualEssential: { label: 'Not included', included: false, emphasis: 'none' },
    businessAdvisory: { label: 'Priority support', included: true, emphasis: 'included' },
    premiumFamilyOffice: { label: 'Included within scope', included: true, emphasis: 'included' },
  },
  {
    id: 'cmp_onboarding_fee',
    category: 'Onboarding fee',
    tooltip: 'One-time engagement setup, ledger review, and onboarding configuration fee.',
    expandedDetail: 'Business Advisory carries a $495 one-time business onboarding fee; Premium Family Office carries a $1,495 one-time premium onboarding fee.',
    individualEssential: { label: 'Not specified', included: false, emphasis: 'none' },
    businessAdvisory: { label: '$495 one-time', included: true, emphasis: 'scoped' },
    premiumFamilyOffice: { label: '$1,495 one-time', included: true, emphasis: 'scoped' },
  },
  {
    id: 'cmp_engagement_period',
    category: 'Engagement period',
    tooltip: 'Minimum commitment term defined in the client engagement agreement.',
    expandedDetail: 'Individual Essential is engaged per filing. Business Advisory and Premium Family Office are structured as 12-month engagements.',
    individualEssential: { label: 'Per filing', included: true, emphasis: 'scoped' },
    businessAdvisory: { label: '12 months', included: true, emphasis: 'scoped' },
    premiumFamilyOffice: { label: '12 months', included: true, emphasis: 'scoped' },
  },
] as const;

export const ENGAGEMENT_TERMS_SUMMARY = [
  { item: 'Individual Essential', pricing: 'Starting at $395 per filing' },
  { item: 'Business Advisory', pricing: 'Starting at $795/month' },
  { item: 'Premium Family Office', pricing: 'Starting at $2,495/month' },
  { item: 'Business onboarding', pricing: '$495' },
  { item: 'Premium onboarding', pricing: '$1,495' },
  { item: 'Additional business entity', pricing: 'Starting at $395/month' },
] as const;

export const ADDITIONAL_ENGAGEMENT_TERMS: readonly string[] = [
  'Business and Premium subscriptions require a 12-month engagement.',
  'Bookkeeping transaction limits must be defined in the engagement letter.',
  'Complex returns are quoted separately.',
  'Out-of-scope services are billed separately.',
  'Same-business-day responses are subject to business hours and availability.',
  'Government filing fees are separate.',
  'Software subscriptions are separate.',
  'Attorney fees and third-party expenses are separate.',
  'Final engagement scope and fees require professional review.',
] as const;

export const PROFESSIONAL_DISCLOSURES: readonly { title: string; body: string }[] = [
  {
    title: 'Licensed Specialist Boundaries',
    body: 'Legal document preparation, investment advice, regulated credit repair and insurance services must be handled by appropriately qualified or licensed professionals where required. Destria Tax Services LLC does not provide legal representation, investment management or regulated services without verified qualifications.',
  },
  {
    title: 'Advisory & Coordination Scope',
    body: 'Estate planning, trust planning, asset protection and wealth-related services are advisory or coordination services within the applicable professional scope, delivered in collaboration with your designated legal, financial or insurance specialists.',
  },
  {
    title: 'IRS Representation & No Guaranteed Outcomes',
    body: 'IRS representation is subject to applicable authorization and practitioner eligibility. Destria Tax Services LLC does not promise guaranteed tax savings, guaranteed IRS settlement approval, guaranteed refunds or guaranteed financial outcomes.',
  },
] as const;

export const PRICING_FAQS: readonly PricingFaqItem[] = [
  {
    id: 'faq_individual_essential',
    question: 'What is included in Individual Essential?',
    answer:
      'Individual Essential starts at $395 per return and includes Federal Form 1040 preparation, state individual tax return preparation, W-2 and standard 1099 processing, encrypted document upload, secure digital document vault, secure messaging with an assigned tax professional, IRS transcript review and analysis, year-round client portal access, a complete tax return package, and a strategic tax review. Complex returns involving self-employment, rental properties, cryptocurrency, capital gains, or additional states may require additional fees.',
  },
  {
    id: 'faq_business_advisory_cost',
    question: 'How much does a business advisory engagement cost?',
    answer:
      'Business Advisory starts at $795 per month on a 12-month engagement ($9,540 base annual subscription) plus a one-time $495 business onboarding fee ($10,035 base first-year total). The base subscription covers one primary business entity, with bookkeeping transaction limits and applicable return filings defined in the signed engagement letter.',
  },
  {
    id: 'faq_business_vs_family_office',
    question: 'What is the difference between Business Advisory and Premium Family Office?',
    answer:
      'Business Advisory (starting at $795/month) focuses on ongoing bookkeeping, reconciliation, quarterly estimated taxes, and annual business filing for one primary operating entity. Premium Family Office (starting at $2,495/month with a $1,495 onboarding fee) is an outsourced executive advisory service built for high-net-worth families, executives, and multi-entity owners requiring proactive year-round tax planning, corporate structuring, estate and trust coordination with legal specialists, custom monthly management reports, monthly executive briefings, and access to founder Desmond Hinds and the senior reviewer.',
  },
  {
    id: 'faq_onboarding_fees',
    question: 'Are there additional onboarding fees?',
    answer:
      'Yes. Business Advisory includes a one-time $495 business onboarding fee, and Premium Family Office includes a one-time $1,495 premium onboarding fee. Individual Essential does not specify an onboarding fee.',
  },
  {
    id: 'faq_additional_entity',
    question: 'Can I add another business entity?',
    answer:
      'Yes. Additional business entities start at $395 per month per entity beyond the single primary business entity covered in Business Advisory. For multi-entity Premium Family Office clients, entity coverage is customized in the engagement scope, and complex multi-entity engagements may exceed $5,000 per month.',
  },
  {
    id: 'faq_bookkeeping_included',
    question: 'Are bookkeeping services included?',
    answer:
      'Monthly bookkeeping and monthly account reconciliation are included within Business Advisory subject to transaction limits defined in your engagement letter, and customized within Premium Family Office. Historical catch-up bookkeeping cleanup is billed separately starting at $195 per month cleaned up.',
  },
  {
    id: 'faq_software_fees',
    question: 'Are software subscription fees included?',
    answer:
      'No. Third-party software subscriptions (such as QuickBooks Online, Xero, or payroll platforms), government filing fees, attorney fees, and other third-party expenses are billed separately from Destria Tax Services advisory fees.',
  },
  {
    id: 'faq_standalone_services',
    question: 'Can I request standalone services?',
    answer:
      'Yes. You may request any standalone or add-on service from our catalog—including business tax returns (Forms 1120, 1120-S, 1065, 1041), nonprofit filings (990 series), entity formation assistance, IRS notice responses and resolution, financial statement preparation, bookkeeping cleanup, or hourly strategy consultations—without enrolling in a monthly subscription.',
  },
  {
    id: 'faq_complex_returns',
    question: 'How are complex tax returns priced?',
    answer:
      'All published package and catalog fees are starting prices. Returns involving self-employment (Schedule C), rental properties (Schedule E), capital gains (Schedule D), cryptocurrency reporting, multiple states, K-1 portfolios, or multi-entity structures are reviewed during consultation and quoted transparently prior to work beginning.',
  },
  {
    id: 'faq_irs_notices',
    question: 'Can Destria assist with IRS notices?',
    answer:
      'Yes. We offer standalone IRS notice response starting at $295, penalty abatement (Form 843) starting at $495/year, installment agreement assistance starting at $495, audit assistance starting at $1,495, and Offer in Compromise assistance starting at $2,995. IRS representation is subject to applicable authorization and practitioner eligibility, and IRS outcomes cannot be guaranteed.',
  },
  {
    id: 'faq_private_family_office',
    question: 'Is the Premium Family Office a traditional private family office?',
    answer:
      'No. Premium Family Office is clearly structured as an outsourced executive tax and financial advisory service provided by Destria Tax Services LLC rather than a fully staffed private family office. Legal drafting, investment management, and insurance placement remain with appropriately licensed specialists.',
  },
  {
    id: 'faq_personalized_quote',
    question: 'How do I receive a personalized quote?',
    answer:
      'Use our interactive Service Cost Estimator or select any package or standalone service to submit a consultation request. Our advisory team reviews your entity structure, filing obligations, and goals before issuing a formal written engagement letter with exact pricing.',
  },
  {
    id: 'faq_document_protection',
    question: 'How are my financial documents protected?',
    answer:
      'Please never enter Social Security numbers, tax IDs, or financial records into the public pricing estimator or consultation form. Once engaged, all sensitive tax documents are exchanged strictly inside the authenticated Destria client portal using encrypted upload, isolated digital vault storage, role-based access controls, and multi-factor authentication.',
  },
] as const;

export function formatUsdFromCents(cents: number, includeCents = false): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: includeCents ? 2 : 0,
    maximumFractionDigits: includeCents ? 2 : 0,
  }).format(dollars);
}

export function getPackageById(id: PrincipalPackageId | null): PricingPackageConfig | null {
  if (!id) return null;
  return PRINCIPAL_PACKAGES.find((pkg) => pkg.id === id) ?? null;
}

export function getServiceById(id: string): StandaloneServiceItem | undefined {
  return STANDALONE_SERVICES.find((svc) => svc.id === id);
}

/**
 * Maps centralized pricing configuration into the shared `ServicePlan` interface
 * used across `AppContext` and public/admin plan references.
 */
export function buildInitialServicePlans(): ServicePlan[] {
  return PRINCIPAL_PACKAGES.map((pkg) => ({
    id: pkg.id,
    name: pkg.name,
    tagline: pkg.tagline,
    price: Math.round(pkg.startingFeeCents / 100),
    billingPeriod: pkg.billingFrequency === 'monthly' ? 'monthly' : 'one_time',
    isPopular: pkg.isPopular,
    description: pkg.summary,
    idealFor: pkg.targetClients.join(', ') + '.',
    features: [...pkg.includedServices],
  }));
}

export interface EstimatorInput {
  selectedPackageId: PrincipalPackageId | null;
  selectedServiceIds: string[];
  additionalBusinessEntities: number;
  additionalStateReturns: number;
  form1099Count: number;
  bookkeepingCleanupMonths: number;
  taxStrategyHours: number;
  executiveConsultHours: number;
}

export interface EstimatorLineItem {
  id: string;
  label: string;
  category: 'monthly' | 'one_time' | 'per_return' | 'annual' | 'hourly' | 'included' | 'review_required';
  amountCents: number;
  unitSummary: string;
  note?: string;
}

export interface EstimatorBreakdown {
  selectedPackage: PricingPackageConfig | null;
  lineItems: EstimatorLineItem[];
  monthlyRecurringCents: number;
  oneTimeFeesCents: number;
  perReturnFeesCents: number;
  annualAddOnFeesCents: number;
  hourlyFeesCents: number;
  estimatedFirstMonthCents: number;
  estimatedAnnualEngagementCents: number;
  baseAnnualSubscriptionCents: number;
  baseFirstYearWithOnboardingCents: number;
  flaggedForReviewItems: { id: string; label: string; reason: string }[];
  includedZeroChargeItems: { id: string; label: string; reason: string }[];
  complexMultiEntityFlag: boolean;
  disclaimer: string;
}

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.floor(value), max);
}

/**
 * Deterministic integer-cent planning estimator with duplicate-charge prevention
 * and scope-review safeguards.
 */
export function calculatePricingEstimate(input: EstimatorInput): EstimatorBreakdown {
  const pkg = getPackageById(input.selectedPackageId);
  const lineItems: EstimatorLineItem[] = [];
  const flaggedForReviewItems: { id: string; label: string; reason: string }[] = [];
  const includedZeroChargeItems: { id: string; label: string; reason: string }[] = [];

  let monthlyRecurringCents = 0;
  let oneTimeFeesCents = 0;
  let perReturnFeesCents = 0;
  let annualAddOnFeesCents = 0;
  let hourlyFeesCents = 0;

  let baseAnnualSubscriptionCents = 0;
  let baseFirstYearWithOnboardingCents = 0;

  if (pkg) {
    if (pkg.billingFrequency === 'monthly') {
      monthlyRecurringCents += pkg.startingFeeCents;
      baseAnnualSubscriptionCents = pkg.startingFeeCents * 12;
      baseFirstYearWithOnboardingCents = baseAnnualSubscriptionCents + (pkg.onboardingFeeCents ?? 0);
      lineItems.push({
        id: `base_${pkg.id}`,
        label: `${pkg.name} (Starting monthly subscription)`,
        category: 'monthly',
        amountCents: pkg.startingFeeCents,
        unitSummary: `${formatUsdFromCents(pkg.startingFeeCents)}/month · 12-month engagement`,
      });
      if (pkg.onboardingFeeCents) {
        oneTimeFeesCents += pkg.onboardingFeeCents;
        lineItems.push({
          id: `onboarding_${pkg.id}`,
          label: `${pkg.name} one-time onboarding fee`,
          category: 'one_time',
          amountCents: pkg.onboardingFeeCents,
          unitSummary: 'One-time setup',
        });
      }
    } else {
      perReturnFeesCents += pkg.startingFeeCents;
      baseFirstYearWithOnboardingCents = pkg.startingFeeCents;
      lineItems.push({
        id: `base_${pkg.id}`,
        label: `${pkg.name} (Starting per-return fee)`,
        category: 'per_return',
        amountCents: pkg.startingFeeCents,
        unitSummary: 'Per filing',
      });
    }
  }

  // Quantity-driven inputs (avoid double-counting if also toggled in selectedServiceIds)
  const entities = clampCount(input.additionalBusinessEntities, 25);
  const states = clampCount(input.additionalStateReturns, 50);
  const forms1099 = clampCount(input.form1099Count, 500);
  const cleanupMonths = clampCount(input.bookkeepingCleanupMonths, 60);
  const taxStrategyHours = clampCount(input.taxStrategyHours, 100);
  const executiveHours = clampCount(input.executiveConsultHours, 100);

  const handledQuantityIds = new Set<string>();

  if (entities > 0) {
    handledQuantityIds.add('svc_additional_entity');
    if (pkg?.id === 'plan_premium_family_office') {
      const reason =
        'Additional business entities under Premium Family Office are customized in your multi-entity advisory scope (complex engagements may exceed $5,000/month).';
      flaggedForReviewItems.push({
        id: 'svc_additional_entity',
        label: `Additional business entities (${entities})`,
        reason,
      });
      lineItems.push({
        id: 'qty_additional_entities',
        label: `Additional business entities (${entities})`,
        category: 'review_required',
        amountCents: 0,
        unitSummary: 'Custom multi-entity review',
        note: reason,
      });
    } else {
      const amount = entities * 39_500;
      monthlyRecurringCents += amount;
      lineItems.push({
        id: 'qty_additional_entities',
        label: `Additional business entities (${entities} × $395/mo)`,
        category: 'monthly',
        amountCents: amount,
        unitSummary: `${formatUsdFromCents(amount)}/month`,
      });
    }
  }

  if (states > 0) {
    handledQuantityIds.add('svc_additional_state');
    const svc = getServiceById('svc_additional_state')!;
    const rule = pkg ? svc.inclusionByPackage[pkg.id] : { behavior: 'separate' as const };
    if (rule.behavior === 'review_required') {
      const reason = rule.reason ?? 'Multi-state filing scope requires professional review.';
      flaggedForReviewItems.push({
        id: svc.id,
        label: `Additional state tax returns (${states})`,
        reason,
      });
      lineItems.push({
        id: 'qty_additional_states',
        label: `Additional state tax returns (${states})`,
        category: 'review_required',
        amountCents: 0,
        unitSummary: 'Flagged for professional review',
        note: reason,
      });
    } else {
      const amount = states * svc.startingFeeCents;
      perReturnFeesCents += amount;
      lineItems.push({
        id: 'qty_additional_states',
        label: `Additional state tax returns (${states} × $95)`,
        category: 'per_return',
        amountCents: amount,
        unitSummary: 'Per filing',
      });
    }
  }

  if (forms1099 > 0) {
    handledQuantityIds.add('svc_1099_filing');
    const svc = getServiceById('svc_1099_filing')!;
    const rule = pkg ? svc.inclusionByPackage[pkg.id] : { behavior: 'separate' as const };
    if (rule.behavior === 'review_required') {
      const reason = rule.reason ?? '1099 volume limits are confirmed in your engagement letter.';
      flaggedForReviewItems.push({
        id: svc.id,
        label: `1099 preparation and filing (${forms1099} forms)`,
        reason,
      });
      lineItems.push({
        id: 'qty_1099_forms',
        label: `1099 preparation and filing (${forms1099} forms)`,
        category: 'review_required',
        amountCents: 0,
        unitSummary: 'Flagged for professional review',
        note: reason,
      });
    } else {
      const amount = forms1099 * svc.startingFeeCents;
      oneTimeFeesCents += amount;
      lineItems.push({
        id: 'qty_1099_forms',
        label: `1099 preparation and filing (${forms1099} × $35)`,
        category: 'one_time',
        amountCents: amount,
        unitSummary: 'Per form',
      });
    }
  }

  if (cleanupMonths > 0) {
    handledQuantityIds.add('svc_bookkeeping_cleanup');
    const amount = cleanupMonths * 19_500;
    oneTimeFeesCents += amount;
    lineItems.push({
      id: 'qty_cleanup_months',
      label: `Bookkeeping cleanup (${cleanupMonths} ${cleanupMonths === 1 ? 'month' : 'months'} × $195)`,
      category: 'one_time',
      amountCents: amount,
      unitSummary: 'One-time catch-up',
    });
  }

  if (taxStrategyHours > 0) {
    handledQuantityIds.add('svc_tax_strategy_consult');
    const svc = getServiceById('svc_tax_strategy_consult')!;
    const rule = pkg ? svc.inclusionByPackage[pkg.id] : { behavior: 'separate' as const };
    if (rule.behavior === 'included') {
      const reason = rule.reason ?? 'Included within selected package scope.';
      includedZeroChargeItems.push({
        id: svc.id,
        label: `Tax strategy consultation (${taxStrategyHours} hr)`,
        reason,
      });
      lineItems.push({
        id: 'qty_tax_strategy_hours',
        label: `Tax strategy consultation (${taxStrategyHours} hr)`,
        category: 'included',
        amountCents: 0,
        unitSummary: 'Included in package ($0 added)',
        note: reason,
      });
    } else if (rule.behavior === 'review_required') {
      const reason = rule.reason ?? 'Strategist consultation hours are reviewed against your advisory scope.';
      flaggedForReviewItems.push({
        id: svc.id,
        label: `Tax strategy consultation (${taxStrategyHours} hr)`,
        reason,
      });
      lineItems.push({
        id: 'qty_tax_strategy_hours',
        label: `Tax strategy consultation (${taxStrategyHours} hr)`,
        category: 'review_required',
        amountCents: 0,
        unitSummary: 'Flagged for professional review',
        note: reason,
      });
    } else {
      const amount = taxStrategyHours * svc.startingFeeCents;
      hourlyFeesCents += amount;
      lineItems.push({
        id: 'qty_tax_strategy_hours',
        label: `Tax strategy consultation (${taxStrategyHours} ${taxStrategyHours === 1 ? 'hr' : 'hrs'} × $295/hr)`,
        category: 'hourly',
        amountCents: amount,
        unitSummary: 'Hourly advisory',
      });
    }
  }

  if (executiveHours > 0) {
    handledQuantityIds.add('svc_executive_business_consult');
    const svc = getServiceById('svc_executive_business_consult')!;
    const rule = pkg ? svc.inclusionByPackage[pkg.id] : { behavior: 'separate' as const };
    if (rule.behavior === 'included') {
      const reason = rule.reason ?? 'Included within Premium Family Office engagement scope.';
      includedZeroChargeItems.push({
        id: svc.id,
        label: `Executive business consultation (${executiveHours} hr)`,
        reason,
      });
      lineItems.push({
        id: 'qty_executive_hours',
        label: `Executive business consultation (${executiveHours} hr)`,
        category: 'included',
        amountCents: 0,
        unitSummary: 'Included in package ($0 added)',
        note: reason,
      });
    } else {
      const amount = executiveHours * svc.startingFeeCents;
      hourlyFeesCents += amount;
      lineItems.push({
        id: 'qty_executive_hours',
        label: `Executive business consultation (${executiveHours} ${executiveHours === 1 ? 'hr' : 'hrs'} × $395/hr)`,
        category: 'hourly',
        amountCents: amount,
        unitSummary: 'Hourly executive advisory',
      });
    }
  }

  // Remaining toggled catalog services
  const uniqueSelectedIds = Array.from(new Set(input.selectedServiceIds));
  for (const serviceId of uniqueSelectedIds) {
    if (handledQuantityIds.has(serviceId)) continue;
    const svc = getServiceById(serviceId);
    if (!svc) continue;

    const rule = pkg ? svc.inclusionByPackage[pkg.id] : { behavior: 'separate' as const };
    if (rule.behavior === 'included') {
      const reason = rule.reason ?? 'Included within selected engagement scope.';
      includedZeroChargeItems.push({ id: svc.id, label: svc.name, reason });
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'included',
        amountCents: 0,
        unitSummary: 'Included in package ($0 added)',
        note: reason,
      });
      continue;
    }

    if (rule.behavior === 'review_required') {
      const reason = rule.reason ?? 'Inclusion depends on entity type and engagement scope.';
      flaggedForReviewItems.push({ id: svc.id, label: svc.name, reason });
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'review_required',
        amountCents: 0,
        unitSummary: 'Flagged for professional review',
        note: reason,
      });
      continue;
    }

    if (svc.billingFrequency === 'monthly') {
      monthlyRecurringCents += svc.startingFeeCents;
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'monthly',
        amountCents: svc.startingFeeCents,
        unitSummary: `Starting at ${formatUsdFromCents(svc.startingFeeCents)} ${svc.billingUnitLabel}`,
      });
    } else if (svc.billingFrequency === 'per_return') {
      perReturnFeesCents += svc.startingFeeCents;
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'per_return',
        amountCents: svc.startingFeeCents,
        unitSummary: `Starting at ${formatUsdFromCents(svc.startingFeeCents)} ${svc.billingUnitLabel}`,
      });
    } else if (svc.billingFrequency === 'per_year') {
      annualAddOnFeesCents += svc.startingFeeCents;
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'annual',
        amountCents: svc.startingFeeCents,
        unitSummary: `Starting at ${formatUsdFromCents(svc.startingFeeCents)} ${svc.billingUnitLabel}`,
      });
    } else if (svc.billingFrequency === 'per_hour') {
      hourlyFeesCents += svc.startingFeeCents;
      lineItems.push({
        id: svc.id,
        label: `${svc.name} (1 hr baseline)`,
        category: 'hourly',
        amountCents: svc.startingFeeCents,
        unitSummary: `Starting at ${formatUsdFromCents(svc.startingFeeCents)} ${svc.billingUnitLabel}`,
      });
    } else {
      oneTimeFeesCents += svc.startingFeeCents;
      lineItems.push({
        id: svc.id,
        label: svc.name,
        category: 'one_time',
        amountCents: svc.startingFeeCents,
        unitSummary: `Starting at ${formatUsdFromCents(svc.startingFeeCents)} ${svc.billingUnitLabel}`,
      });
    }
  }

  const nonRecurringTotalCents =
    oneTimeFeesCents + perReturnFeesCents + annualAddOnFeesCents + hourlyFeesCents;
  const estimatedFirstMonthCents = monthlyRecurringCents + nonRecurringTotalCents;
  const estimatedAnnualEngagementCents = monthlyRecurringCents * 12 + nonRecurringTotalCents;

  const complexMultiEntityFlag =
    entities >= 2 ||
    (pkg?.id === 'plan_premium_family_office' &&
      (entities >= 1 ||
        uniqueSelectedIds.some((id) =>
          ['svc_form_1120', 'svc_form_1120s', 'svc_form_1065', 'svc_form_1041', 'svc_corp_restructuring'].includes(id)
        )));

  return {
    selectedPackage: pkg,
    lineItems,
    monthlyRecurringCents,
    oneTimeFeesCents,
    perReturnFeesCents,
    annualAddOnFeesCents,
    hourlyFeesCents,
    estimatedFirstMonthCents,
    estimatedAnnualEngagementCents,
    baseAnnualSubscriptionCents,
    baseFirstYearWithOnboardingCents,
    flaggedForReviewItems,
    includedZeroChargeItems,
    complexMultiEntityFlag,
    disclaimer: PRICING_CATALOG_META.planningDisclaimer,
  };
}
