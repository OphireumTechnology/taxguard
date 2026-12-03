import type { StrategyCategory, TaxStrategyRecord } from '../types';

export interface StrategyCategoryMeta {
  label: string;
  description: string;
}

export const STRATEGY_CATEGORIES_MAP: Record<StrategyCategory, StrategyCategoryMeta> = {
  individuals: { label: 'Individuals & High Earners', description: 'Income timing, bracket optimization, and deduction planning for W-2 and investment taxpayers.' },
  families: { label: 'Families & Education', description: '529 education savings, dependent credits, and multi-generational family tax planning.' },
  self_employed: { label: 'Self-Employed & Freelancers', description: 'Schedule C optimization, QBI deduction, solo 401(k), and quarterly estimated tax strategies.' },
  small_businesses: { label: 'Small Businesses', description: 'Entity structuring, Section 179 & bonus depreciation, and accountable reimbursement plans.' },
  s_corporations: { label: 'S-Corporations', description: 'Reasonable compensation analysis, shareholder basis tracking, and payroll vs. distribution planning.' },
  c_corporations: { label: 'C-Corporations', description: 'QSBS Section 1202 eligibility, accumulated earnings management, and corporate credit capture.' },
  partnerships: { label: 'Partnerships & LLCs', description: 'Special allocations, capital account compliance, and PTET state pass-through elections.' },
  real_estate: { label: 'Real Estate & Investors', description: 'Cost segregation, Section 1031 exchanges, passive loss rules, and REPS qualification.' },
  retirement: { label: 'Retirement Planning', description: 'Roth conversion ladders, defined benefit cash-balance plans, and RMD optimization.' },
  estates_trusts: { label: 'Estates & Trusts', description: 'Gift tax exclusions, grantor trust structuring, and fiduciary income distribution planning.' },
  charitable_planning: { label: 'Charitable Planning', description: 'Donor-advised funds, appreciated securities gifting, and qualified charitable distributions.' },
  payroll_benefits: { label: 'Payroll & Benefits', description: 'HSA/FSA maximization, Section 125 cafeteria plans, and executive deferred compensation.' },
  credits_incentives: { label: 'Credits & Incentives', description: 'R&D tax credits (Section 41), clean energy incentives, and hiring tax credits.' },
  state_local_tax: { label: 'State & Local Tax (SALT)', description: 'Nexus mitigation, apportionment optimization, and state pass-through entity tax elections.' },
  international: { label: 'International Tax', description: 'FBAR/FATCA compliance, foreign tax credits, and cross-border entity reporting.' },
  year_end_planning: { label: 'Year-End Planning', description: 'Tax-loss harvesting, capital gain deferral, and December acceleration/deferral reviews.' },
};

export const INITIAL_TAX_STRATEGIES: TaxStrategyRecord[] = [
  {
    id: 'strat-scorp-comp',
    strategyName: 'S-Corporation Reasonable Compensation & PTET Election',
    category: 's_corporations',
    plainLanguageSummary:
      'Calibrate W-2 officer compensation against market benchmarks while evaluating state Pass-Through Entity Tax (PTET) elections to mitigate federal SALT deduction caps.',
    eligibleTaxpayerType: 'S-Corporation, Single-Member LLC taxed as S-Corp',
    taxObjective: 'Reduce self-employment/FICA exposure and preserve state income tax deductibility at the entity level.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal + Participating States (incl. SC)',
    requiredDocuments: [
      'Prior year Form 1120-S and Schedule K-1s',
      'Current year YTD Payroll Register & Forms 941',
      'Profit & Loss Statement and Balance Sheet',
      'Officer role & hours documentation',
    ],
    workflowChecklist: [
      { id: 'sc-1', step: 'Benchmark officer duties against industry compensation data', requiredRole: 'Accountant' },
      { id: 'sc-2', step: 'Verify state PTET election statutory deadline and binding rules', requiredRole: 'Reviewer' },
      { id: 'sc-3', step: 'Document election and payroll adjustment in client workpaper', requiredRole: 'Accountant' },
    ],
    potentialBenefits: [
      'Defensible separation of labor compensation from capital distributions',
      'Federal deduction of state income taxes paid at entity level where permitted',
    ],
    materialRisksAndLimitations: [
      'Under-compensating officers invites IRS reclassification and payroll penalties',
      'Irrevocable state PTET election windows vary strictly by state',
    ],
    officialAuthority: {
      title: 'IRC § 1366 & IRS Notice 2020-75',
      codeCitation: 'IRC §§ 1366, 3121(d); IRS Notice 2020-75',
      url: 'https://www.irs.gov/businesses/small-businesses-self-employed/s-corporation-compensation-and-medical-insurance-issues',
    },
    status: 'active',
    assignedProfessional: 'Destria Advisory Practice',
    clientSuitabilityAssessment: 'Suitable for profitable S-Corporations with net business income exceeding market salary benchmarks.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-15',
        notes: 'Verified Statutory Authority',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-15',
    version: '2025.1',
  },
  {
    id: 'strat-cost-seg',
    strategyName: 'Engineered Cost Segregation & Section 179D / Bonus Depreciation',
    category: 'real_estate',
    plainLanguageSummary:
      'Reclassify qualified building components from 27.5-year or 39-year structural depreciation into 5-, 7-, and 15-year MACRS recovery schedules.',
    eligibleTaxpayerType: 'Commercial Real Estate Owner, Residential Rental Investor, Partnership / LLC',
    taxObjective: 'Accelerate non-cash depreciation deductions to offset active or qualifying real estate income.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal (IRC § 168) + Conforming States',
    requiredDocuments: [
      'Closing Disclosure / Settlement Statement (HUD-1 / ALTA)',
      'Architectural plans, appraisal, or renovation invoices',
      'Prior depreciation schedules (Form 4562)',
    ],
    workflowChecklist: [
      { id: 'cs-1', step: 'Confirm placed-in-service date and basis allocation (land vs. improvements)', requiredRole: 'Accountant' },
      { id: 'cs-2', step: 'Evaluate passive activity (IRC § 469) vs. Real Estate Professional status', requiredRole: 'Reviewer' },
      { id: 'cs-3', step: 'Tie engineering study asset classes to Form 4562', requiredRole: 'Accountant' },
    ],
    potentialBenefits: [
      'Front-loads depreciation deductions in early ownership years',
      'Supports Form 3115 catch-up depreciation for prior-year acquisitions without amending',
    ],
    materialRisksAndLimitations: [
      'Passive loss limitations may suspend deductions unless active income criteria are met',
      'Depreciation recapture (IRC §§ 1245/1250) applies upon taxable disposition',
    ],
    officialAuthority: {
      title: 'IRC § 168(k) & IRS Cost Segregation Audit Techniques Guide',
      codeCitation: 'IRC § 168(k); Rev. Proc. 2024-23',
      url: 'https://www.irs.gov/businesses/cost-segregation-audit-techniques-guide-chapter-1-introduction',
    },
    status: 'active',
    assignedProfessional: 'Destria Real Estate Advisory',
    clientSuitabilityAssessment: 'Most effective for acquired or constructed properties with depreciable basis over $500,000.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-18',
        notes: 'Verified Audit Guide Alignment',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-18',
    version: '2025.1',
  },
  {
    id: 'strat-accountable-plan',
    strategyName: 'Corporate Accountable Expense Reimbursement Plan (IRC § 62)',
    category: 'small_businesses',
    plainLanguageSummary:
      'Establish a written accountable plan so S-Corp or C-Corp shareholder-employees are reimbursed tax-free for verified business use of home office, mileage, and travel.',
    eligibleTaxpayerType: 'S-Corporation, C-Corporation',
    taxObjective: 'Capture legitimate business deductions disallowed as unreimbursed employee expenses on Schedule A.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal (IRC § 62(a)(2)(A))',
    requiredDocuments: [
      'Board resolution & signed Accountable Plan Policy',
      'Monthly expense reports with receipts and mileage logs',
      'Home office square-footage measurement worksheet',
    ],
    workflowChecklist: [
      { id: 'ap-1', step: 'Adopt formal written policy requiring substantiation within 60 days', requiredRole: 'Client' },
      { id: 'ap-2', step: 'Reconcile reimbursements to GL expense accounts outside W-2 Box 1', requiredRole: 'Bookkeeper' },
      { id: 'ap-3', step: 'Verify timely return of any excess advances within 120 days', requiredRole: 'Accountant' },
    ],
    potentialBenefits: [
      'Reimbursements are deductible by the corporation and excluded from employee W-2 wages',
      'Avoids payroll taxes on verified corporate expense reimbursements',
    ],
    materialRisksAndLimitations: [
      'Missing receipts or unreturned advances convert the plan to a taxable nonaccountable plan',
    ],
    officialAuthority: {
      title: 'Treas. Reg. § 1.62-2 Reimbursements and Other Expense Allowance Arrangements',
      codeCitation: 'IRC § 62(a)(2)(A); Treas. Reg. § 1.62-2',
      url: 'https://www.irs.gov/publications/p463',
    },
    status: 'active',
    assignedProfessional: 'Destria Advisory Practice',
    clientSuitabilityAssessment: 'Recommended for all closely held S-Corp and C-Corp owner-operators.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-10',
        notes: 'Approved Standard Policy Template',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-10',
    version: '2025.1',
  },
  {
    id: 'strat-solo401k-db',
    strategyName: 'Solo 401(k) & Cash-Balance Defined Benefit Layering',
    category: 'retirement',
    plainLanguageSummary:
      'Combine employer profit-sharing contributions with a qualified cash-balance pension plan to shield high self-employed or pass-through earnings in pre-tax retirement accounts.',
    eligibleTaxpayerType: 'Self-Employed, S-Corporation Owner, Partnership',
    taxObjective: 'Maximize tax-deferred retirement contributions while managing QBI (IRC § 199A) taxable income thresholds.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal (IRC §§ 401(k), 412, 199A)',
    requiredDocuments: [
      'Prior & projected business net income / W-2 wages',
      'Actuarial Census (owner and any eligible employees)',
      'Signed Plan Adoption Agreement before tax-year filing deadlines',
    ],
    workflowChecklist: [
      { id: 'ret-1', step: 'Run W-2 vs. QBI marginal savings simulation with CPA and actuary', requiredRole: 'Accountant' },
      { id: 'ret-2', step: 'Confirm ERISA non-discrimination testing if non-owner staff exist', requiredRole: 'Reviewer' },
      { id: 'ret-3', step: 'Verify timely contribution funding before extended return deadline', requiredRole: 'Accountant' },
    ],
    potentialBenefits: [
      'Substantial pre-tax deferral capacity beyond standard IRA or SEP limits',
      'Can bring SSTB income back below Section 199A phase-out thresholds',
    ],
    materialRisksAndLimitations: [
      'Defined benefit plans carry multi-year minimum funding commitments and actuarial fees',
    ],
    officialAuthority: {
      title: 'IRC § 404 Deduction for Contributions to an Employees Trust',
      codeCitation: 'IRC §§ 401(k), 404(a), 415',
      url: 'https://www.irs.gov/retirement-plans/one-participant-401k-plans',
    },
    status: 'active',
    assignedProfessional: 'Destria Advisory Practice',
    clientSuitabilityAssessment: 'Best suited for high-margin business owners aged 40+ with consistent cash flow.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-20',
        notes: 'Verified 2025 Contribution Limits',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-20',
    version: '2025.1',
  },
  {
    id: 'strat-rd-credit',
    strategyName: 'Federal & State Research Credit (IRC § 41) Substantiation',
    category: 'credits_incentives',
    plainLanguageSummary:
      'Identify qualifying technical engineering, software architecture, or manufacturing process development activities for dollar-for-dollar R&D tax credits (including payroll tax offset for qualified small businesses).',
    eligibleTaxpayerType: 'C-Corporation, S-Corporation, Partnership, Startup',
    taxObjective: 'Offset federal income tax or qualified employer payroll taxes while maintaining strict § 174 capitalization compliance.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal (IRC §§ 41, 174) + State Credits',
    requiredDocuments: [
      'Project technical narratives and engineering time-tracking logs',
      'W-2 wage breakdown and US contractor 1099-NEC invoices',
      'Form 6765 & Form 8974 computation workpapers',
    ],
    workflowChecklist: [
      { id: 'rd-1', step: 'Apply IRS four-part test to each technical project', requiredRole: 'Accountant' },
      { id: 'rd-2', step: 'Reconcile § 174 amortization schedules with § 41 QRE base', requiredRole: 'Reviewer' },
    ],
    potentialBenefits: [
      'Direct tax credit rather than a mere deduction',
      'Up to $500,000 payroll tax offset for qualifying early-stage businesses',
    ],
    materialRisksAndLimitations: [
      'Requires contemporaneous project documentation; § 174 capitalization increases near-term taxable income',
    ],
    officialAuthority: {
      title: 'IRC § 41 Credit for Increasing Research Activities (Form 6765)',
      codeCitation: 'IRC §§ 41, 174, 280C(c)',
      url: 'https://www.irs.gov/forms-pubs/about-form-6765',
    },
    status: 'active',
    assignedProfessional: 'Destria Credits & Incentives Team',
    clientSuitabilityAssessment: 'Applicable to engineering, SaaS, biotech, and custom manufacturing firms with US R&D payroll.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-22',
        notes: 'Updated for Revised Form 6765',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-22',
    version: '2025.1',
  },
  {
    id: 'strat-daf-qcd',
    strategyName: 'Bunching Charitable Gifts via Donor-Advised Fund & Appreciated Stock',
    category: 'charitable_planning',
    plainLanguageSummary:
      'Contribute long-term appreciated securities into a Donor-Advised Fund in high-income years to exceed the standard deduction threshold while avoiding capital gains tax.',
    eligibleTaxpayerType: 'Individual, Family, Trust',
    taxObjective: 'Maximize itemized charitable deductions while eliminating unrealized capital gains on contributed shares.',
    applicableTaxYear: '2025',
    jurisdiction: 'Federal (IRC § 170)',
    requiredDocuments: [
      'Brokerage lot cost-basis statement (>1 year holding period)',
      'Charitable acknowledgment receipt from sponsoring DAF organization',
      'Prior year Schedule A tax return',
    ],
    workflowChecklist: [
      { id: 'ch-1', step: 'Confirm 30% AGI cap for appreciated capital gain property', requiredRole: 'Accountant' },
      { id: 'ch-2', step: 'Verify direct DTC share transfer completion prior to December 31', requiredRole: 'Reviewer' },
    ],
    potentialBenefits: [
      'Fair market value deduction without recognizing built-in capital gain',
      'Multi-year charitable grant flexibility in one tax year',
    ],
    materialRisksAndLimitations: [
      'Transfers to a DAF are irrevocable; cash vs. appreciated property AGI percentage limits apply',
    ],
    officialAuthority: {
      title: 'IRC § 170 Charitable Contributions & Gifts',
      codeCitation: 'IRC § 170(b)(1)(C); IRS Pub. 526',
      url: 'https://www.irs.gov/publications/p526',
    },
    status: 'active',
    assignedProfessional: 'Destria Private Client Advisory',
    clientSuitabilityAssessment: 'Ideal for taxpayers experiencing liquidity events, RSU vests, or concentrated stock gains.',
    professionalReviewRequirement: true,
    approvalHistory: [
      {
        version: '2025.1',
        approvedBy: 'Practice Senior Reviewer',
        approvedDate: '2025-01-12',
        notes: 'Verified 2025 Standard Deduction Thresholds',
      },
    ],
    expirationDate: '2025-12-31',
    lastReviewedDate: '2025-01-12',
    version: '2025.1',
  },
];
