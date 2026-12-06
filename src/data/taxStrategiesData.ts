import type { StrategyCategory, TaxStrategyRecord } from '../types';

export const STRATEGY_CATEGORIES_MAP: Record<
  StrategyCategory,
  { label: string; description: string }
> = {
  individuals: {
    label: 'Individuals',
    description: 'Deduction timing, bracket management, and AMT planning for wage earners.',
  },
  families: {
    label: 'Families',
    description: 'Education credits, 529 funding, and dependent tax optimization.',
  },
  self_employed: {
    label: 'Self-Employed',
    description: 'Schedule C deductions, QBI, and solo retirement plans.',
  },
  small_business: {
    label: 'Small Business',
    description: 'Section 179 expensing, accountable plans, and entity structure.',
  },
  s_corp: {
    label: 'S-Corporations',
    description: 'Reasonable compensation, shareholder basis, and PTET elections.',
  },
  c_corp: {
    label: 'C-Corporations',
    description: 'QSBS Section 1202, fringe benefits, and retained capital strategy.',
  },
  partnerships: {
    label: 'Partnerships',
    description: '704(b) allocations, guaranteed payments, and basis planning.',
  },
  real_estate: {
    label: 'Real Estate',
    description: 'Cost segregation, 1031 exchanges, and REPS qualification.',
  },
  retirement: {
    label: 'Retirement',
    description: 'Solo 401(k), cash balance plans, and Roth conversion ladders.',
  },
  estates_trusts: {
    label: 'Estates & Trusts',
    description: 'Grantor trusts, lifetime gifting, and step-up in basis coordination.',
  },
  charitable: {
    label: 'Charitable Giving',
    description: 'Donor-advised funds, appreciated asset gifts, and QCDs.',
  },
  credits_incentives: {
    label: 'Credits & Incentives',
    description: 'R&D tax credits, energy incentives, and FICA tip credits.',
  },
  payroll_benefits: {
    label: 'Payroll & Benefits',
    description: 'HSA, HRA, and tax-advantaged employee compensation frameworks.',
  },
  state_local: {
    label: 'State & Local (SALT)',
    description: 'Multi-state nexus, apportionment, and PTET workarounds.',
  },
  international: {
    label: 'International',
    description: 'Foreign tax credits, FBAR/FATCA compliance, and treaty review.',
  },
  year_end: {
    label: 'Year-End Planning',
    description: 'Q4 tax-loss harvesting, bonus timing, and safe-harbor projections.',
  },
};

const baseChecklist = [
  { id: 'step_1', step: 'Client eligibility & fact-pattern intake', requiredRole: 'accountant' },
  { id: 'step_2', step: 'Substantiation & statutory calculation tie-out', requiredRole: 'accountant' },
  { id: 'step_3', step: 'Senior reviewer technical sign-off', requiredRole: 'reviewer' },
];

export const INITIAL_TAX_STRATEGIES: TaxStrategyRecord[] = [
  {
    id: 'strat_scorp_election',
    strategyName: 'S-Corporation Reasonable Compensation & SE Tax Optimization',
    category: 's_corp',
    plainLanguageSummary:
      'Evaluating an S-Corp election for profitable LLCs and sole proprietorships to separate reasonable W-2 compensation from net business distributions.',
    eligibleTaxpayerType: 'Profitable Single-Member LLCs & Sole Proprietors ($80k+ net profit)',
    taxObjective: 'Reduce self-employment tax exposure while maintaining full IRS compliance.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal (IRS) & State Conformity Jurisdictions',
    requiredDocuments: ['Prior Year Tax Return', 'YTD Profit & Loss', 'Payroll Summary'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Potentially lowers 15.3% self-employment tax on net distributions above reasonable salary',
      'Preserves eligibility for Section 199A QBI deduction',
    ],
    materialRisksAndLimitations: [
      'Requires defensible reasonable compensation study and timely payroll filings',
      'Late Form 2553 elections require Rev. Proc. 2013-30 reasonable cause statement',
    ],
    officialAuthority: {
      title: 'IRC Section 1362 & Reasonable Compensation Guidance',
      codeCitation: '26 U.S.C. § 1362 / § 1366',
      url: 'https://www.irs.gov/businesses/small-businesses-self-employed/s-corporations',
    },
    status: 'active',
    assignedProfessional: 'Desmond Hinds, CEO & Senior Tax Strategist',
    clientSuitabilityAssessment: 'Evaluated against net operating profit, industry wage benchmarks, and admin cost.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
  {
    id: 'strat_cost_segregation',
    strategyName: 'Accelerated Depreciation & Engineering Cost Segregation',
    category: 'real_estate',
    plainLanguageSummary:
      'Reclassifying qualifying commercial and residential rental building components into 5-, 7-, and 15-year MACRS property lives to accelerate depreciation.',
    eligibleTaxpayerType: 'Commercial & Residential Rental Property Owners ($500k+ basis)',
    taxObjective: 'Accelerate non-cash depreciation deductions to improve near-term after-tax cash flow.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal (IRS)',
    requiredDocuments: ['Closing Disclosure / Settlement Statement', 'Property Appraisal', 'Prior Depreciation Schedule'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Front-loads depreciation deductions in early ownership years',
      'Pairs effectively with Real Estate Professional Status (REPS) or short-term rental rules',
    ],
    materialRisksAndLimitations: [
      'Passive activity loss limitations apply unless material participation criteria are met',
      'Subject to Section 1245 / 1250 depreciation recapture upon sale',
    ],
    officialAuthority: {
      title: 'IRS Cost Segregation Audit Techniques Guide',
      codeCitation: '26 U.S.C. § 167 / § 168',
      url: 'https://www.irs.gov/businesses/cost-segregation-audit-techniques-guide-table-of-contents',
    },
    status: 'active',
    assignedProfessional: 'Destria Real Estate Advisory Desk',
    clientSuitabilityAssessment: 'Requires engineering study cost-benefit verification and hold-period modeling.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
  {
    id: 'strat_qbi_199a',
    strategyName: 'Section 199A Qualified Business Income (QBI) Optimization',
    category: 'small_business',
    plainLanguageSummary:
      'Structuring W-2 wages, UBIA property basis, and taxable income thresholds to maximize the up-to-20% pass-through business deduction.',
    eligibleTaxpayerType: 'Sole Proprietors, Partnerships, S-Corps, and Qualifying Trusts',
    taxObjective: 'Preserve full 20% QBI deduction above phase-out thresholds.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal (IRS)',
    requiredDocuments: ['Entity K-1 or Schedule C', 'Form W-3 / W-2 Totals', 'Fixed Asset UBIA Schedule'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Deducts up to 20% of qualified business income from federal taxable income',
      'Retirement contributions can reduce taxable income below SSTB phase-out limits',
    ],
    materialRisksAndLimitations: [
      'Specified Service Trade or Business (SSTB) phase-outs apply at higher incomes',
      'Aggregation elections must satisfy Treas. Reg. § 1.199A-4 consistency rules',
    ],
    officialAuthority: {
      title: 'Qualified Business Income Deduction',
      codeCitation: '26 U.S.C. § 199A',
      url: 'https://www.irs.gov/newsroom/qualified-business-income-deduction',
    },
    status: 'active',
    assignedProfessional: 'Destria Small Business Practice',
    clientSuitabilityAssessment: 'Reviewed annually prior to year-end payroll and retirement elections.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
  {
    id: 'strat_cash_balance_retirement',
    strategyName: 'Solo 401(k) & Cash Balance Defined Benefit Plan Stacking',
    category: 'retirement',
    plainLanguageSummary:
      'Combining profit-sharing 401(k) plans with an actuarial Cash Balance Plan to shelter substantial pre-tax income for high-earning business owners.',
    eligibleTaxpayerType: 'High-Income Business Owners, Physicians & Consultants',
    taxObjective: 'Maximize tax-deferred retirement wealth accumulation and reduce current marginal tax.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal (IRS / DOL)',
    requiredDocuments: ['Census & W-2 Compensation Data', 'Entity Profit Projection', 'Prior Plan Documents'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Enables six-figure annual tax-deductible contributions depending on age and income',
      'Lowers AGI to unlock additional deductions and credits',
    ],
    materialRisksAndLimitations: [
      'Requires ongoing multi-year funding commitment and annual Form 5500 actuarial certification',
      'Employee nondiscrimination testing applies when staff are employed',
    ],
    officialAuthority: {
      title: 'Defined Benefit & 401(k) Contribution Limits',
      codeCitation: '26 U.S.C. § 401(a) / § 415',
      url: 'https://www.irs.gov/retirement-plans',
    },
    status: 'active',
    assignedProfessional: 'Destria Wealth & Retirement Desk',
    clientSuitabilityAssessment: 'Coordinated with credentialed TPA/actuary prior to tax-year close.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
  {
    id: 'strat_ptet_salt',
    strategyName: 'Pass-Through Entity Tax (PTET) State SALT Deduction Election',
    category: 'state_local',
    plainLanguageSummary:
      'Electing entity-level state income tax payment for qualifying S-Corps and partnerships to bypass individual federal SALT deduction limitations.',
    eligibleTaxpayerType: 'Profitable S-Corps & Partnerships in PTET-Conforming States',
    taxObjective: 'Convert non-deductible personal state income taxes into fully deductible business expenses.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal Notice 2020-75 & Participating States (incl. SC)',
    requiredDocuments: ['State Apportionment Workpaper', 'Owner Residency Roster', 'Quarterly State Payment Receipts'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Bypasses individual $10,000 federal SALT deduction cap',
      'Reduces federal pass-through K-1 ordinary income',
    ],
    materialRisksAndLimitations: [
      'State election deadlines and binding rules vary by state',
      'Nonresident credit treatment must be verified across owner home states',
    ],
    officialAuthority: {
      title: 'IRS Notice 2020-75 Entity-Level State Income Taxes',
      codeCitation: 'IRS Notice 2020-75',
      url: 'https://www.irs.gov/pub/irs-drop/n-20-75.pdf',
    },
    status: 'active',
    assignedProfessional: 'Destria State & Local Tax Desk',
    clientSuitabilityAssessment: 'Calculated state-by-state before election cutoffs.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
  {
    id: 'strat_rd_credit',
    strategyName: 'Section 41 R&D Tax Credit & Payroll Tax Offset',
    category: 'credits_incentives',
    plainLanguageSummary:
      'Documenting qualified engineering, software development, and prototyping wages and supplies to claim dollar-for-dollar federal and state tax credits.',
    eligibleTaxpayerType: 'Software, Engineering, Manufacturing & Design Businesses',
    taxObjective: 'Offset federal income tax or qualified small-business payroll taxes.',
    applicableTaxYear: '2025 / 2026',
    jurisdiction: 'Federal (IRS) & Participating States',
    requiredDocuments: ['Project Technical Narratives', 'Time Tracking & Payroll Allocation', 'Contractor Invoices'],
    workflowChecklist: baseChecklist,
    potentialBenefits: [
      'Dollar-for-dollar tax credit reduction on qualifying R&D expenditures',
      'Qualified startups can offset up to $500,000 in employer payroll taxes',
    ],
    materialRisksAndLimitations: [
      'Must satisfy the statutory four-part test with contemporaneous documentation',
      'Section 174 amortization interplay must be modeled concurrently',
    ],
    officialAuthority: {
      title: 'Credit for Increasing Research Activities',
      codeCitation: '26 U.S.C. § 41 / Form 6765',
      url: 'https://www.irs.gov/forms-pubs/about-form-6765',
    },
    status: 'active',
    assignedProfessional: 'Destria Credits & Incentives Team',
    clientSuitabilityAssessment: 'Requires technical project review and payroll substantiation.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '1.0.0',
        approvedBy: 'Senior Tax Review Committee',
        approvedDate: '2025-01-15',
        notes: 'Approved for 2025/2026 practice library',
      },
    ],
    expirationDate: '2026-12-31',
    lastReviewedDate: '2025-01-15',
    version: '1.0.0',
  },
];
