import { StrategyCategory } from '../../../types';

export interface StrategyCategoryVisualAsset {
  jpg: string;
  webp: string;
  alt: string;
}

export const STRATEGY_CATEGORY_VISUALS: Record<StrategyCategory, StrategyCategoryVisualAsset> = {
  individuals: {
    jpg: '/images/family-tax-planning.jpg',
    webp: '/images/family-tax-planning.webp',
    alt: 'Individual tax planning consultation',
  },
  families: {
    jpg: '/images/family-tax-planning.jpg',
    webp: '/images/family-tax-planning.webp',
    alt: 'Family and dependent tax strategy',
  },
  self_employed: {
    jpg: '/images/small-business-growth.jpg',
    webp: '/images/small-business-growth.webp',
    alt: 'Self-employed Schedule C and retirement planning',
  },
  small_business: {
    jpg: '/images/business-tax-strategy.jpg',
    webp: '/images/business-tax-strategy.webp',
    alt: 'Small business tax optimization',
  },
  s_corp: {
    jpg: '/images/corporate-business-advisory.jpg',
    webp: '/images/corporate-business-advisory.webp',
    alt: 'S-Corporation compensation and PTET structuring',
  },
  c_corp: {
    jpg: '/images/corporate-tax-compliance.jpg',
    webp: '/images/corporate-tax-compliance.webp',
    alt: 'C-Corporation QSBS and retained capital planning',
  },
  partnerships: {
    jpg: '/images/financial-advisory-planning.jpg',
    webp: '/images/financial-advisory-planning.webp',
    alt: 'Partnership allocation and basis planning',
  },
  real_estate: {
    jpg: '/images/estate-legacy-planning.jpg',
    webp: '/images/estate-legacy-planning.webp',
    alt: 'Real estate cost segregation and 1031 exchanges',
  },
  retirement: {
    jpg: '/images/tax-advisory-planning.jpg',
    webp: '/images/tax-advisory-planning.webp',
    alt: 'Retirement contribution and Roth ladder optimization',
  },
  estates_trusts: {
    jpg: '/images/estate-legacy-planning.jpg',
    webp: '/images/estate-legacy-planning.webp',
    alt: 'Estate, trust, and wealth transfer governance',
  },
  charitable: {
    jpg: '/images/private-consultation-experience.jpg',
    webp: '/images/private-consultation-experience.webp',
    alt: 'Charitable giving and donor-advised funds',
  },
  credits_incentives: {
    jpg: '/images/tax-credit-research.jpg',
    webp: '/images/tax-credit-research.webp',
    alt: 'Federal R&D and statutory tax credits',
  },
  payroll_benefits: {
    jpg: '/images/payroll-administration.jpg',
    webp: '/images/payroll-administration.webp',
    alt: 'Payroll, HSA, and executive benefits planning',
  },
  state_local: {
    jpg: '/images/tax-strategies/tax-strategy-workspace.jpg',
    webp: '/images/tax-strategies/tax-strategy-workspace.webp',
    alt: 'Multi-state SALT and nexus apportionment',
  },
  international: {
    jpg: '/images/executive-consultation-suite.jpg',
    webp: '/images/executive-consultation-suite.webp',
    alt: 'Cross-border tax treaty and foreign credit compliance',
  },
  year_end: {
    jpg: '/images/tax-strategies/tax-strategies-hero.jpg',
    webp: '/images/tax-strategies/tax-strategies-hero.webp',
    alt: 'Year-end tax-loss harvesting and safe-harbor planning',
  },
};
