import type { IndustrySolutionRecord } from '../types';

export const INDUSTRIES_DATA: IndustrySolutionRecord[] = [
  {
    id: 'ind_construction',
    slug: 'construction-contractors',
    name: 'Construction & Contractors',
    tagline: 'Job costing, percentage-of-completion schedules, and multi-state nexus compliance.',
    overview:
      'General contractors, specialty trades, and commercial builders require disciplined WIP schedules, equipment Section 179 planning, and multi-jurisdiction payroll compliance.',
    entityTypes: ['S-Corp (1120-S)', 'C-Corp (1120)', 'Multi-Member LLC (1065)'],
    keyForms: ['Form 1120-S / 1065', 'Form 1099-NEC', 'Schedule L & M-1', 'Form 4562'],
    taxChallenges: [
      'Percentage-of-completion vs. completed-contract revenue timing',
      'Heavy equipment depreciation and Section 179 vs. bonus phasing',
      'Subcontractor 1099 compliance and multi-state project nexus',
    ],
    advisorySolutions: [
      'Job-level gross margin & WIP schedule reconciliation',
      'Quarterly estimated tax modeling aligned with progress billing',
      'Equipment acquisition timing & accelerated cost recovery analysis',
    ],
    bookkeepingFocus: [
      'Project-coded direct labor, materials, and subcontractor ledgers',
      'Retainage receivable/payable tracking',
      'Equipment loan amortization & fixed-asset schedules',
    ],
  },
  {
    id: 'ind_real_estate',
    slug: 'real-estate-investors',
    name: 'Real Estate Investors & Syndications',
    tagline: 'Cost segregation, Schedule E portfolios, partnership K-1s, and Section 1031 planning.',
    overview:
      'Active landlords, commercial developers, and real estate partnerships benefit from structured basis tracking, passive loss grouping, and capital gain deferral.',
    entityTypes: ['Partnership (1065)', 'Single-Member LLC', 'S-Corp Management Co'],
    keyForms: ['Form 1065 & K-1', 'Schedule E', 'Form 8824 (1031)', 'Form 4797'],
    taxChallenges: [
      'Real Estate Professional Status (REPS) substantiation & material participation logs',
      '704(b) capital account maintenance and waterfall allocations',
      'Depreciation recapture planning on disposition or refinance',
    ],
    advisorySolutions: [
      'Engineering-backed cost segregation coordination',
      '1031 like-kind exchange timeline and boot minimization review',
      'Pass-through entity tax (PTET) election modeling',
    ],
    bookkeepingFocus: [
      'Property-by-property P&L and escrow/reserve reconciliation',
      'Capital improvement vs. repair expense classification (TPR)',
      'Partner capital contributions, distributions, and debt basis schedules',
    ],
  },
  {
    id: 'ind_healthcare',
    slug: 'healthcare-medical-practices',
    name: 'Healthcare & Medical Practices',
    tagline: 'Physician compensation modeling, entity structuring, and practice accounting.',
    overview:
      'Physicians, dental groups, and specialty clinics navigate high marginal brackets, malpractice overhead, and retirement plan optimization.',
    entityTypes: ['Professional S-Corp', 'PC / PLLC', 'Management Services Organization'],
    keyForms: ['Form 1120-S', 'Form 941 / 940', 'Form 5500 (Retirement)', 'Form 1040'],
    taxChallenges: [
      'Reasonable W-2 compensation balancing for S-Corp shareholder-physicians',
      'Insurance reimbursement timing and accounts receivable reconciliation',
      'High-earner retirement deferral limits and cash balance plan coordination',
    ],
    advisorySolutions: [
      'Defined benefit / cash balance plan contribution modeling',
      'Medical equipment Section 179 and leasehold improvement planning',
      'Multi-partner buy-in / buy-out tax structuring',
    ],
    bookkeepingFocus: [
      'EHR/billing clearinghouse deposit tie-outs',
      'Provider productivity compensation tracking',
      'DEA/licensing and CME expense categorization',
    ],
  },
  {
    id: 'ind_legal',
    slug: 'legal-professional-services',
    name: 'Legal & Professional Services',
    tagline: 'IOLTA trust accounting integrity, partnership allocations, and PTET elections.',
    overview:
      'Law firms, consulting partnerships, and advisory boutiques require strict client trust accounting controls and partner-level tax forecasting.',
    entityTypes: ['LLP / Partnership (1065)', 'Professional Corp', 'S-Corp'],
    keyForms: ['Form 1065 & K-1', 'Form 1120-S', 'State PTET Schedules', 'Form 1099-NEC'],
    taxChallenges: [
      'Three-way IOLTA trust reconciliation and unearned retainer recognition',
      'Guaranteed payments vs. distributive share optimization',
      'Multi-state remote partner nexus and composite filings',
    ],
    advisorySolutions: [
      'Partner quarterly estimated tax and safe-harbor projections',
      'Pass-through entity SALT cap workaround elections',
      'Accountable plan reimbursement policy setup',
    ],
    bookkeepingFocus: [
      'Matter-level client cost advances and trust ledger auditability',
      'Partner draw and capital account reconciliation',
      'Monthly accrual-to-cash tax conversion schedules',
    ],
  },
  {
    id: 'ind_logistics',
    slug: 'transportation-trucking-logistics',
    name: 'Transportation & Logistics',
    tagline: 'Fleet depreciation, multi-jurisdiction apportionment, and per-diem compliance.',
    overview:
      'Owner-operators, regional fleets, and freight brokerages require tight fuel/maintenance margin tracking and DOT per-diem substantiation.',
    entityTypes: ['S-Corp (1120-S)', 'LLC', 'C-Corp'],
    keyForms: ['Form 2290 (HVUT)', 'Form 4562', 'IFTA Schedules', 'Form 1099-NEC'],
    taxChallenges: [
      'Special transportation industry 80% per-diem substantiation rules',
      'Tractor/trailer MACRS 3-year and 5-year recovery optimization',
      'Multi-state mileage apportionment and Heavy Highway Vehicle Use Tax',
    ],
    advisorySolutions: [
      'Fleet lease-vs-purchase tax modeling',
      'Driver W-2 vs. independent contractor classification risk review',
      'Quarterly cash-flow and fuel surcharge margin reporting',
    ],
    bookkeepingFocus: [
      'ELD/dispatch settlement reconciliation against factoring deposits',
      'Per-truck P&L and maintenance reserve tracking',
      'IFTA fuel tax and toll ledger verification',
    ],
  },
  {
    id: 'ind_technology',
    slug: 'technology-saas-ecommerce',
    name: 'Technology, SaaS & E-Commerce',
    tagline: 'Multi-state sales nexus, R&D credit documentation, and accrual accounting.',
    overview:
      'Software founders, digital agencies, and high-volume online sellers require SaaS revenue recognition, inventory COGS precision, and Section 174 compliance.',
    entityTypes: ['Delaware C-Corp (1120)', 'S-Corp (1120-S)', 'LLC'],
    keyForms: ['Form 1120 / 1120-S', 'Form 6765 (R&D)', 'Form 8992 (GILTI)', 'Sales Tax Returns'],
    taxChallenges: [
      'Section 174 R&E capitalization vs. Section 41 R&D credit substantiation',
      'Wayfair economic sales tax nexus across 45+ jurisdictions',
      'QSBS Section 1202 eligibility documentation for founders and investors',
    ],
    advisorySolutions: [
      'R&D tax credit engineering & payroll tax offset analysis',
      'QSBS qualification & entity conversion planning',
      'Multi-state sales tax nexus monitoring & registration strategy',
    ],
    bookkeepingFocus: [
      'ASC 606 deferred revenue and ARR/MRR reconciliation',
      'Stripe/Shopify/Amazon payout clearing and merchant fee tie-outs',
      'Landed inventory and COGS capitalization',
    ],
  },
  {
    id: 'ind_restaurants',
    slug: 'restaurants-hospitality',
    name: 'Restaurants & Hospitality',
    tagline: 'FICA tip credit compliance, POS reconciliation, and multi-unit cost controls.',
    overview:
      'Independent restaurants, franchise operators, and hospitality groups depend on daily POS-to-bank accuracy, tip reporting, and prime-cost visibility.',
    entityTypes: ['Multi-Member LLC (1065)', 'S-Corp (1120-S)', 'C-Corp'],
    keyForms: ['Form 8846 (FICA Tip Credit)', 'Form 8027', 'Form 941', 'Sales & Hospitality Tax'],
    taxChallenges: [
      'Capturing the Section 45B FICA Tip Credit accurately',
      'Third-party delivery marketplace fee and sales tax reconciliation',
      'Inventory shrinkage and prime-cost (food + labor) variance control',
    ],
    advisorySolutions: [
      'FICA Tip Credit maximization across locations',
      'Franchise royalty & build-out leasehold depreciation planning',
      'Entity isolation for multi-location liability and tax clarity',
    ],
    bookkeepingFocus: [
      'Daily POS z-tape to merchant batch deposit reconciliation',
      'Weekly food/beverage inventory & vendor AP aging',
      'Payroll tip pool & hospitality tax remittance tracking',
    ],
  },
  {
    id: 'ind_nonprofits',
    slug: 'nonprofits-foundations',
    name: 'Nonprofits & Foundations',
    tagline: 'Form 990 transparency, fund accounting clarity, and grant compliance.',
    overview:
      '501(c)(3) charities, private foundations, and trade associations rely on clean restricted-fund accounting, UBIT monitoring, and governance readiness.',
    entityTypes: ['501(c)(3) Public Charity', 'Private Foundation', '501(c)(6) Association'],
    keyForms: ['Form 990 / 990-EZ / 990-PF', 'Form 990-T (UBIT)', 'State Charity Registrations'],
    taxChallenges: [
      'Functional expense allocation across program, management, and fundraising',
      'Unrelated Business Income Tax (UBIT) exposure on non-mission revenue',
      'Board governance disclosures and public support test monitoring',
    ],
    advisorySolutions: [
      'Pre-filing Form 990 governance and public-support diagnostic review',
      'UBIT boundary structuring for sponsorships and events',
      'Audit-ready restricted net asset schedules',
    ],
    bookkeepingFocus: [
      'Donor-restricted vs. unrestricted fund tracking',
      'Grant draw-down and budget-to-actual reporting',
      'In-kind contribution valuation documentation',
    ],
  },
];
