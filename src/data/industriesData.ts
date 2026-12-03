import type { IndustrySolutionRecord } from '../types';

export const INDUSTRIES_DATA: IndustrySolutionRecord[] = [
  {
    id: 'ind-construction',
    slug: 'construction-contractors',
    name: 'Construction & Contractors',
    tagline: 'Job costing, percentage-of-completion accounting, and multi-state contractor compliance.',
    description:
      'General contractors, specialty trades, and commercial builders face complex WIP schedules, retainage tracking, 1099-NEC subcontractor compliance, and bonding-grade financial statements.',
    keyChallenges: [
      'Work-in-progress (WIP) revenue recognition vs. cash/completed-contract tax elections',
      'Tracking retainage receivables/payables and certified payroll across multi-state jobsites',
      'High audit exposure on subcontractor classification and missing Forms W-9 / 1099-NEC',
    ],
    strategicSolutions: [
      'IRC § 460 contract accounting method evaluation (cash, completed contract, or PCM)',
      'Job-level gross margin reconciliation tied directly to Schedule L / Form 1120-S',
      'Section 179 and bonus depreciation timing for heavy equipment and fleet vehicles',
    ],
    applicableForms: ['Form 1120-S / 1065', 'Form 4562', 'Form 1099-NEC', 'State Contractor License Schedules'],
    recommendedServicePlan: 'Business Advisory & Accounting Suite',
    clientCaseExample:
      'Reconciled 14 active commercial WIP schedules and corrected retainage tax timing for a Southeast mechanical contractor.',
  },
  {
    id: 'ind-real-estate',
    slug: 'real-estate-investors',
    name: 'Real Estate & Investors',
    tagline: 'Portfolio tax strategy, cost segregation coordination, and partnership K-1 accuracy.',
    description:
      'Residential landlords, syndicators, developers, and short-term rental operators require precise basis tracking, passive loss grouping elections, and 1031 exchange documentation.',
    keyChallenges: [
      'Navigating passive activity rules (IRC § 469) vs. Real Estate Professional Status (REPS)',
      'Allocating purchase price between land, building, and personal property components',
      'Multi-member LLC capital account (IRC § 704(b)) and debt basis reporting on Schedule K-1',
    ],
    strategicSolutions: [
      'Property-by-property depreciation and cost segregation workpaper integration',
      'Section 1031 like-kind exchange timeline and Form 8824 basis rollover tracking',
      'Qualified Business Income (IRC § 199A) rental safe harbor documentation',
    ],
    applicableForms: ['Schedule E', 'Form 1065 & K-1', 'Form 8582', 'Form 8824', 'Form 4562'],
    recommendedServicePlan: 'Comprehensive Tax Strategy & Portfolio Plan',
    clientCaseExample:
      'Structured multi-property depreciation schedules and verified basis rollovers across 6 rental LLCs.',
  },
  {
    id: 'ind-healthcare',
    slug: 'healthcare-medical-practices',
    name: 'Healthcare & Medical Practices',
    tagline: 'Entity structuring, practice buy-in planning, and revenue-cycle ledger integrity.',
    description:
      'Physicians, dental groups, therapists, and specialty clinics navigate Specified Service Trade or Business (SSTB) rules, high compensation planning, and insurance payer adjustments.',
    keyChallenges: [
      'Phasing out of IRC § 199A QBI deduction due to SSTB income thresholds',
      'Reconciling EMR billing collections, patient refunds, and payer write-offs to the GL',
      'Equipment leasing vs. purchasing for clinical diagnostics and imaging systems',
    ],
    strategicSolutions: [
      'Cash-balance defined benefit + 401(k) layering to bring taxable income below SSTB thresholds',
      'S-Corp reasonable compensation benchmarking backed by MGMA compensation data',
      'Monthly clearing-account reconciliation between practice management systems and bank deposits',
    ],
    applicableForms: ['Form 1120-S / 1065', 'Form 941', 'Form 5500 Coordination', 'Form 8995-A'],
    recommendedServicePlan: 'Practice CFO & Tax Advisory',
    clientCaseExample:
      'Restructured compensation and retirement contributions for a 4-provider dental practice while tightening payer reconciliation.',
  },
  {
    id: 'ind-legal',
    slug: 'legal-professional-services',
    name: 'Legal & Professional Services',
    tagline: 'IOLTA trust accounting rigor, partner capital tracking, and multi-state nexus.',
    description:
      'Law firms, engineering consultancies, and architectural practices require strict separation of client trust funds, accurate partner draws, and multi-jurisdictional apportionment.',
    keyChallenges: [
      'Strict segregation of client IOLTA / retainer trust accounts from operating revenue',
      'Partner guaranteed payments vs. distributive shares and state PTET elections',
      'Remote staff creating multi-state payroll withholding and corporate nexus obligations',
    ],
    strategicSolutions: [
      'Three-way IOLTA trust ledger reconciliation audit controls',
      'State Pass-Through Entity Tax (PTET) modeling for partners across resident and source states',
      'Accountable reimbursement plans for partner travel, CLE, and client development expenses',
    ],
    applicableForms: ['Form 1065 / 1120-S', 'Schedule K-1 / K-2', 'Multi-State Nonresident Returns'],
    recommendedServicePlan: 'Partnership & Professional Advisory Plan',
    clientCaseExample:
      'Implemented monthly trust-ledger controls and multi-state partner withholding compliance for a regional litigation firm.',
  },
  {
    id: 'ind-logistics',
    slug: 'transportation-trucking-logistics',
    name: 'Transportation, Trucking & Logistics',
    tagline: 'IFTA fuel tax coordination, Form 2290 compliance, and per-diem optimization.',
    description:
      'Fleet operators, owner-operators, and freight brokers manage thin operating margins, heavy highway vehicle taxes, DOT per-diem substantiation, and multi-state mileage apportionment.',
    keyChallenges: [
      'Substantiating DOT hours-of-service per-diem deductions under IRS Rev. Proc. rules',
      'Tracking tractor/trailer financing, lease-to-own contracts, and MACRS depreciation',
      'Managing IFTA quarterly fuel reports and Form 2290 Heavy Highway Vehicle Use Tax',
    ],
    strategicSolutions: [
      'Unit-level profitability tracking (revenue per mile vs. fuel, maintenance, and insurance)',
      'Accurate DOT per-diem computation and ELD log substantiation packs',
      'Owner-operator S-Corp payroll vs. sole-proprietorship self-employment tax comparison',
    ],
    applicableForms: ['Schedule C / Form 1120-S', 'Form 2290', 'Form 4562', 'IFTA Quarterly Filings'],
    recommendedServicePlan: 'Fleet Accounting & Compliance Plan',
    clientCaseExample:
      'Standardized unit-level P&L reporting and DOT per-diem workpapers for a 12-truck regional carrier.',
  },
  {
    id: 'ind-tech',
    slug: 'technology-saas-ecommerce',
    name: 'Technology, SaaS & E-Commerce',
    tagline: 'Section 174 capitalization, R&D credits, and economic sales-tax nexus.',
    description:
      'Software companies and multi-channel e-commerce brands deal with deferred revenue, inventory COGS capitalization (IRC § 263A), marketplace sales tax nexus, and R&D rules.',
    keyChallenges: [
      'Mandatory IRC § 174 software development capitalization and multi-year amortization',
      'Post-Wayfair economic nexus sales tax collection across 45+ states',
      'Reconciling Stripe, Shopify, Amazon FBA payouts, merchant fees, and chargebacks',
    ],
    strategicSolutions: [
      'IRC § 41 R&D credit documentation aligned cleanly with § 174 amortization schedules',
      'Accrual-basis SaaS MRR/ARR and deferred revenue reconciliation to Form 1120 / 1120-S',
      'Gross-to-net merchant settlement clearing workflows for e-commerce marketplaces',
    ],
    applicableForms: ['Form 1120 / 1120-S', 'Form 6765 (R&D)', 'Form 8974', 'State Sales & Use Tax'],
    recommendedServicePlan: 'Growth & Technology Tax Suite',
    clientCaseExample:
      'Reconciled multi-channel Stripe/Amazon settlements and prepared § 174 capitalization schedules for a SaaS startup.',
  },
  {
    id: 'ind-hospitality',
    slug: 'restaurants-hospitality',
    name: 'Restaurants & Hospitality',
    tagline: 'Tip credit capture (Form 8846), POS daily reconciliation, and prime cost control.',
    description:
      'Restaurants, catering groups, and boutique hospitality operators require daily POS-to-bank matching, payroll tip reporting, inventory costing, and FICA Tip Credit recovery.',
    keyChallenges: [
      'Missing out on the federal IRC § 45B FICA Tip Credit due to incomplete payroll mapping',
      'Reconciling Toast/Square/DoorDash settlements, gift card liabilities, and sales taxes',
      'Controlling combined food and labor prime costs in a tight-margin environment',
    ],
    strategicSolutions: [
      'Automated Form 8846 Credit for Employer Social Security and Medicare Taxes Paid on Certain Employee Tips',
      'Daily POS clearing-ledger design separating gross sales, tips payable, and delivery fees',
      'Quarterly sales-tax liability verification against state revenue filings',
    ],
    applicableForms: ['Form 1120-S / 1065', 'Form 8846', 'Form 8027', 'Form 941', 'State Sales Tax'],
    recommendedServicePlan: 'Hospitality Bookkeeping & Tax Plan',
    clientCaseExample:
      'Recovered overlooked Form 8846 FICA tip credits and reconciled third-party delivery settlements across three locations.',
  },
  {
    id: 'ind-nonprofit',
    slug: 'nonprofits-foundations',
    name: 'Nonprofits & Foundations',
    tagline: 'Form 990 transparency, restricted grant tracking, and UBIT compliance.',
    description:
      '501(c)(3) charities, associations, and private foundations must maintain public support tests, track donor-restricted net assets, and evaluate unrelated business taxable income.',
    keyChallenges: [
      'Allocating functional expenses across Program Services, Management, and Fundraising',
      'Tracking temporarily restricted grants vs. unrestricted operating funds',
      'Monitoring Unrelated Business Income Tax (UBIT) exposure on non-mission revenue',
    ],
    strategicSolutions: [
      'Fund-accounting chart of accounts structured cleanly for Form 990 Part IX & Schedule A',
      'Public support ratio monitoring and board governance policy review (Conflict of Interest, Whistleblower)',
      'Form 990-T analysis whenever sponsorship, advertising, or debt-financed income arises',
    ],
    applicableForms: ['Form 990 / 990-EZ / 990-PF', 'Form 990-T', 'State Charitable Solicitation Renewals'],
    recommendedServicePlan: 'Nonprofit Compliance & Reporting Plan',
    clientCaseExample:
      'Restructured fund-level grant reporting and functional expense allocations ahead of annual Form 990 filing.',
  },
];
