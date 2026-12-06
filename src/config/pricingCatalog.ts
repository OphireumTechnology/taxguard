export type PrincipalPackageId =
  | 'plan_individual_essential'
  | 'plan_business_advisory'
  | 'plan_family_office';

export interface PricingPackageConfig {
  id: PrincipalPackageId;
  name: string;
  tagline: string;
  summary: string;
  startingFeeCents: number;
  currency: 'USD';
  billingFrequency: 'per_return' | 'monthly' | 'annual';
  detailAnchorId: string;
  highlighted?: boolean;
  features: string[];
}

export interface StandaloneServiceItem {
  id: string;
  name: string;
  category: string;
  description: string;
  startingFeeCents: number;
  currency: 'USD';
  billingUnitLabel: string;
  estimatorQuantityKind?:
    | 'entities'
    | 'states'
    | 'forms_1099'
    | 'cleanup_months'
    | 'tax_strategy_hours'
    | 'executive_hours';
}

export interface EstimatorInput {
  selectedPackageId: PrincipalPackageId;
  selectedServiceIds: string[];
  additionalBusinessEntities: number;
  additionalStateReturns: number;
  form1099Count: number;
  bookkeepingCleanupMonths: number;
  taxStrategyHours: number;
  executiveConsultHours: number;
}

export interface PricingEstimateBreakdown {
  packageId: PrincipalPackageId;
  packageName: string;
  baseFeeCents: number;
  addOnsFeeCents: number;
  totalEstimatedCents: number;
  billingFrequency: PricingPackageConfig['billingFrequency'];
  lineItems: Array<{ label: string; amountCents: number }>;
}

export const PRICING_CATALOG_META = {
  seo: {
    title: 'Transparent Tax & Advisory Pricing | Destria Tax Services, LLC',
    description:
      'Review transparent starting fees for individual tax preparation, business advisory retainers, and executive wealth engagements.',
    canonicalUrl: 'https://destriataxservices.com/pricing',
  },
} as const;

export const PRINCIPAL_PACKAGES: PricingPackageConfig[] = [
  {
    id: 'plan_individual_essential',
    name: 'Individual Essential',
    tagline: 'Precision Form 1040 & Deduction Optimization',
    summary: 'Comprehensive federal and primary state return preparation with encrypted digital vault access.',
    startingFeeCents: 45000,
    currency: 'USD',
    billingFrequency: 'per_return',
    detailAnchorId: 'detail-individual-essential',
    features: [
      'Federal Form 1040 & 1 State Return',
      'W-2, 1099 & Schedule A/B/D Review',
      'AI-Assisted Document OCR & Tie-Out',
      'CPA Technical Quality Review',
      'Encrypted Client Vault Access',
    ],
  },
  {
    id: 'plan_business_advisory',
    name: 'Business Tax & Advisory',
    tagline: 'Full-Cycle Entity Compliance & Accounting',
    summary: 'Year-round strategic tax planning, entity compliance (1120-S, 1065, 1120), and quarterly advisory.',
    startingFeeCents: 125000,
    currency: 'USD',
    billingFrequency: 'monthly',
    detailAnchorId: 'detail-business-advisory',
    highlighted: true,
    features: [
      'Entity Return (1120-S / 1065 / 1120)',
      'Monthly Book-to-Tax Reconciliation',
      'Quarterly Estimated Tax Projections',
      'Section 199A & S-Corp Salary Optimization',
      'Dedicated Senior Tax Advisor',
    ],
  },
  {
    id: 'plan_family_office',
    name: 'Executive & Family Office',
    tagline: 'Multi-Entity Wealth & Legacy Stewardship',
    summary: 'Bespoke multi-state, trust, estate, and executive tax governance for complex portfolios.',
    startingFeeCents: 350000,
    currency: 'USD',
    billingFrequency: 'monthly',
    detailAnchorId: 'detail-family-office',
    features: [
      'Multi-Entity & Trust (Form 1041) Coordination',
      'Multi-State Apportionment & Nexus Strategy',
      'Cost Segregation & 1031 Exchange Planning',
      'Priority IRS Audit Defense Representation',
      'Executive Concierge & Quarterly Reviews',
    ],
  },
];

export const STANDALONE_SERVICES: StandaloneServiceItem[] = [
  {
    id: 'svc_additional_entity',
    name: 'Additional Business Entity Return',
    category: 'Business Tax',
    description: 'Preparation of an additional Form 1120-S, 1065, or 1120 entity filing.',
    startingFeeCents: 145000,
    currency: 'USD',
    billingUnitLabel: 'ENTITY',
    estimatorQuantityKind: 'entities',
  },
  {
    id: 'svc_additional_state',
    name: 'Additional State Return',
    category: 'Multi-State',
    description: 'Preparation and apportionment for each additional state filing jurisdiction.',
    startingFeeCents: 22500,
    currency: 'USD',
    billingUnitLabel: 'STATE',
    estimatorQuantityKind: 'states',
  },
  {
    id: 'svc_1099_filing',
    name: 'Form 1099-NEC / 1099-MISC Preparation',
    category: 'Compliance',
    description: 'Contractor tin verification and electronic e-filing per recipient.',
    startingFeeCents: 3500,
    currency: 'USD',
    billingUnitLabel: 'FORM',
    estimatorQuantityKind: 'forms_1099',
  },
  {
    id: 'svc_bookkeeping_cleanup',
    name: 'Historical Bookkeeping Cleanup',
    category: 'Accounting',
    description: 'Prior-month general ledger reconstruction and bank reconciliation.',
    startingFeeCents: 65000,
    currency: 'USD',
    billingUnitLabel: 'MONTH',
    estimatorQuantityKind: 'cleanup_months',
  },
  {
    id: 'svc_tax_strategy_hour',
    name: 'Targeted Tax Strategy Session',
    category: 'Advisory',
    description: 'Dedicated CPA strategy modeling for entity elections or capital events.',
    startingFeeCents: 35000,
    currency: 'USD',
    billingUnitLabel: 'HOUR',
    estimatorQuantityKind: 'tax_strategy_hours',
  },
  {
    id: 'svc_executive_hour',
    name: 'Executive Financial Stewardship',
    category: 'Advisory',
    description: 'On-demand senior partner guidance on complex wealth & estate matters.',
    startingFeeCents: 45000,
    currency: 'USD',
    billingUnitLabel: 'HOUR',
    estimatorQuantityKind: 'executive_hours',
  },
];

export function calculatePricingEstimate(input: EstimatorInput): PricingEstimateBreakdown {
  const pkg = PRINCIPAL_PACKAGES.find((p) => p.id === input.selectedPackageId) ?? PRINCIPAL_PACKAGES[1];
  const lineItems: Array<{ label: string; amountCents: number }> = [
    { label: pkg.name, amountCents: pkg.startingFeeCents },
  ];
  let addOnsFeeCents = 0;

  const addItem = (label: string, unitCents: number, qty: number) => {
    if (qty > 0) {
      const amount = unitCents * qty;
      addOnsFeeCents += amount;
      lineItems.push({ label: `${label} × ${qty}`, amountCents: amount });
    }
  };

  addItem('Additional Business Entity', 145000, input.additionalBusinessEntities);
  addItem('Additional State Return', 22500, input.additionalStateReturns);
  addItem('Form 1099 Filing', 3500, input.form1099Count);
  addItem('Bookkeeping Cleanup Month', 65000, input.bookkeepingCleanupMonths);
  addItem('Tax Strategy Hour', 35000, input.taxStrategyHours);
  addItem('Executive Consultation Hour', 45000, input.executiveConsultHours);

  for (const id of input.selectedServiceIds) {
    const svc = STANDALONE_SERVICES.find((s) => s.id === id);
    if (svc && !svc.estimatorQuantityKind) {
      addOnsFeeCents += svc.startingFeeCents;
      lineItems.push({ label: svc.name, amountCents: svc.startingFeeCents });
    }
  }

  return {
    packageId: pkg.id,
    packageName: pkg.name,
    baseFeeCents: pkg.startingFeeCents,
    addOnsFeeCents,
    totalEstimatedCents: pkg.startingFeeCents + addOnsFeeCents,
    billingFrequency: pkg.billingFrequency,
    lineItems,
  };
}
