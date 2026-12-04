import React, { useEffect } from 'react';
import { useApp, PageRoute } from '../../context/AppContext';
import { COMPANY_BRANDING, COMPANY_CONTACT } from '../../config/companyBranding';
import {
  PRICING_CATALOG_META,
  PRINCIPAL_PACKAGES,
  STANDALONE_SERVICES,
} from '../../config/pricingCatalog';
import { BRAND_ASSETS, BRAND_WEBSITE_URL } from '../../utils/assets';

interface PageMetadata {
  title: string;
  description: string;
  canonicalPath: string;
  ogType?: string;
  noIndex?: boolean;
}

const BRAND_NAME = COMPANY_BRANDING.displayName;

const PAGE_METADATA_MAP: Partial<Record<PageRoute, PageMetadata>> = {
  home: {
    title: `${BRAND_NAME} | Tax Preparation, Advisory & Wealth Planning`,
    description: `${BRAND_NAME} provides intelligent tax preparation, strategic corporate accounting, and wealth planning powered by experienced CPA professionals and advanced AI intelligence.`,
    canonicalPath: '/',
    ogType: 'website'
  },
  services: {
    title: `Intelligent Tax & Accounting Services | ${BRAND_NAME}`,
    description: 'Comprehensive tax preparation (1040, 1120S, 1065), year-round business bookkeeping, IRS notice resolution, and AI-accelerated audit preparation.',
    canonicalPath: '/services',
    ogType: 'website'
  },
  tax_strategies: {
    title: `Tax Reduction Strategies & Planning Catalog | ${BRAND_NAME}`,
    description: 'Explore 16 strategic tax reduction domains: Section 199A QBI, S-Corp optimization, cost segregation, real estate 1031s, and executive planning.',
    canonicalPath: '/tax-strategies',
    ogType: 'website'
  },
  industries: {
    title: `Specialized Commercial Industry Practices | ${BRAND_NAME}`,
    description: 'Tailored tax and accounting frameworks for construction, real estate syndications, medical practices, legal professionals, and tech businesses.',
    canonicalPath: '/industries',
    ogType: 'website'
  },
  about: {
    title: `About Our Firm & Practice Principles | ${BRAND_NAME}`,
    description: `Learn about ${BRAND_NAME}: our client-first heritage, dual-layer CPA & AI review architecture, and fiduciary dedication.`,
    canonicalPath: '/about',
    ogType: 'website'
  },
  founder: {
    title: `Leadership & Practice Vision | ${BRAND_NAME}`,
    description: `Executive biography and practice leadership of ${BRAND_NAME}.`,
    canonicalPath: '/founder',
    ogType: 'profile'
  },
  pricing: {
    title: PRICING_CATALOG_META.seo.title,
    description: PRICING_CATALOG_META.seo.description,
    canonicalPath: '/pricing',
    ogType: 'website'
  },
  book_consultation: {
    title: `Schedule an Advisory Consultation | ${BRAND_NAME}`,
    description: 'Book an intelligent strategy session with our senior tax advisory team. Virtual, phone, or in-office appointments available.',
    canonicalPath: '/book-consultation',
    ogType: 'website'
  },
  resources: {
    title: `Tax Resources, Deadlines & FAQ | ${BRAND_NAME}`,
    description: 'Essential filing deadlines, downloadable document preparation checklists, tax bracket references, and answers to common taxpayer questions.',
    canonicalPath: '/resources',
    ogType: 'website'
  },
  careers: {
    title: `Careers & Professional Opportunities | ${BRAND_NAME}`,
    description: 'Join our modern accounting and tax advisory team. Explore open positions for tax preparers, senior accountants, and client managers.',
    canonicalPath: '/careers',
    ogType: 'website'
  },
  job_detail: {
    title: `Career Opportunity Details | ${BRAND_NAME}`,
    description: `Review role responsibilities, qualifications, compensation structure, and application instructions for open positions at ${BRAND_NAME}.`,
    canonicalPath: '/careers/job',
    ogType: 'website'
  },
  contact: {
    title: `Contact Our Office | ${BRAND_NAME}`,
    description: `Get in touch with ${BRAND_NAME}. Call ${COMPANY_CONTACT.phoneDisplay}, email ${COMPANY_CONTACT.email}, or submit a message to our Columbia, SC team.`,
    canonicalPath: '/contact',
    ogType: 'website'
  },
  privacy: {
    title: `Privacy Policy & GLBA Notice | ${BRAND_NAME}`,
    description: 'Our commitment to protecting nonpublic personal financial information under the Gramm-Leach-Bliley Act and IRC Section 7216.',
    canonicalPath: '/privacy',
    ogType: 'website'
  },
  terms: {
    title: `Terms of Service & Client Engagement | ${BRAND_NAME}`,
    description: 'Terms governing public website access, consultation scheduling, client portal usage, and professional engagement responsibilities.',
    canonicalPath: '/terms',
    ogType: 'website'
  },
  disclaimers: {
    title: `Professional & Statutory Disclaimers | ${BRAND_NAME}`,
    description: 'Important legal and regulatory notices: IRS non-affiliation, outcome disclaimers, Circular 230 disclosure, and professional credentials.',
    canonicalPath: '/disclaimers',
    ogType: 'website'
  },
  security: {
    title: `Security Architecture & Data Safeguards | ${BRAND_NAME}`,
    description: 'Administrative, technical, and operational safeguards designed to protect sensitive client documents and financial records.',
    canonicalPath: '/security',
    ogType: 'website'
  },
  accessibility: {
    title: `Accessibility Statement (WCAG 2.1 AA) | ${BRAND_NAME}`,
    description: 'Our commitment to digital accessibility, keyboard operability, screen reader support, and WCAG 2.1 Level AA compliance.',
    canonicalPath: '/accessibility',
    ogType: 'website'
  },
  cookies: {
    title: `Cookie Policy & Privacy Preferences | ${BRAND_NAME}`,
    description: `Information about strictly necessary cookies, preferences, and privacy controls at ${BRAND_NAME}.`,
    canonicalPath: '/cookies',
    ogType: 'website'
  },
  portals: {
    title: `Secure Client & Staff Portals | ${BRAND_NAME}`,
    description: 'Access encrypted portals for clients, accounting professionals, reviewers, and administrative leadership.',
    canonicalPath: '/portals',
    ogType: 'website'
  },
  public_v2: {
    title: `${BRAND_NAME} | Corporate Advisory Experience`,
    description: 'Dedicated financial advisory, tax optimization, and corporate accounting services for businesses and individuals.',
    canonicalPath: '/v2',
    ogType: 'website'
  },
  live_calendar: {
    title: `Live Appointment Booking | ${BRAND_NAME}`,
    description: `Direct interactive scheduling for consultation sessions with ${BRAND_NAME}.`,
    canonicalPath: '/calendar',
    ogType: 'website'
  },
  virtual_consultation_room: {
    title: `Virtual Consultation Room | ${BRAND_NAME}`,
    description: 'Secure, encrypted virtual advisory room for client consultations.',
    canonicalPath: '/meeting',
    ogType: 'website'
  },
  portal: {
    title: `Client Portal | ${BRAND_NAME}`,
    description: 'Encrypted client portal for tax document exchange, return reviews, e-signatures, and real-time filing status tracking.',
    canonicalPath: '/portal',
    ogType: 'website'
  },
  client_portal: {
    title: `Client Portal | ${BRAND_NAME}`,
    description: 'Encrypted client portal for tax document exchange, return reviews, e-signatures, and real-time filing status tracking.',
    canonicalPath: '/portal',
    ogType: 'website'
  },
  client_login: {
    title: `Client Portal Sign In | ${BRAND_NAME}`,
    description: 'Secure client sign-in for tax organizers, documents, and status tracking.',
    canonicalPath: '/portal/login',
    ogType: 'website'
  },
  client_register: {
    title: `Client Account Registration | ${BRAND_NAME}`,
    description: `Register for a new secure client account with ${BRAND_NAME}.`,
    canonicalPath: '/portal/register',
    ogType: 'website'
  },
  staff: {
    title: `Staff Portal | ${BRAND_NAME}`,
    description: 'Authorized workspace for accountants, reviewers, and practice staff.',
    canonicalPath: '/staff',
    ogType: 'website'
  },
  staff_login: {
    title: `Staff Portal Sign In | ${BRAND_NAME}`,
    description: 'Authorized sign-in for accountants, reviewers, and practice staff.',
    canonicalPath: '/staff/login',
    ogType: 'website'
  },
  admin_portal: {
    title: `Practice Management Portal | ${BRAND_NAME}`,
    description: `Authorized administrative and practice management portal for ${BRAND_NAME} personnel.`,
    canonicalPath: '/admin',
    ogType: 'website'
  },
  staff_account_security: {
    title: `Account Security | ${BRAND_NAME}`,
    description: 'Session and security history management for authorized practice staff.',
    canonicalPath: '/staff/account-security',
    ogType: 'website'
  },
  tax_forms_library: {
    title: `Tax Forms Library | ${BRAND_NAME}`,
    description: 'Reference catalog of federal, state and local tax forms for authorized practice staff.',
    canonicalPath: '/staff/forms',
    ogType: 'website'
  },
  super_admin_console: {
    title: `Super Administrator Console | ${BRAND_NAME}`,
    description: 'Authorized super administrator console.',
    canonicalPath: '/staff/super-admin',
    ogType: 'website',
    noIndex: true
  },
  admin_login: {
    title: `Super Administrator Sign In | ${BRAND_NAME}`,
    description: 'Authorized executive and system administration authentication gateway.',
    canonicalPath: '/admin/login',
    ogType: 'website',
    noIndex: true
  },
  admin_command_center: {
    title: `Super Administrator Command Center | ${BRAND_NAME}`,
    description: 'Centralized governance, security monitoring, AI oversight, and audit administration.',
    canonicalPath: '/admin/dashboard',
    ogType: 'website',
    noIndex: true
  },
  admin_users: {
    title: `Staff & Access Administration | ${BRAND_NAME}`,
    description: 'Authorized staff onboarding, role governance, and session access administration.',
    canonicalPath: '/admin/users',
    ogType: 'website',
    noIndex: true
  },
  admin_security: {
    title: `Security Command Center | ${BRAND_NAME}`,
    description: 'Security monitoring, MFA enforcement status, and session revocation controls.',
    canonicalPath: '/admin/security',
    ogType: 'website',
    noIndex: true
  },
  admin_audit: {
    title: `Audit & Accountability Center | ${BRAND_NAME}`,
    description: 'Immutable tenant-scoped administrative and compliance audit records.',
    canonicalPath: '/admin/audit',
    ogType: 'website',
    noIndex: true
  },
  admin_ai_control: {
    title: `AI Workforce Governance | ${BRAND_NAME}`,
    description: 'Authorized AI agent registry, commissioning governance, and emergency kill-switch controls.',
    canonicalPath: '/admin/ai-control',
    ogType: 'website',
    noIndex: true
  },
  admin_settings: {
    title: `System Configuration | ${BRAND_NAME}`,
    description: 'Authorized enterprise security, session policy, and system configuration controls.',
    canonicalPath: '/admin/settings',
    ogType: 'website',
    noIndex: true
  },
  admin_dashboard: {
    title: `Executive Admin Dashboard | ${BRAND_NAME}`,
    description: 'Firm operations, workflow queues, and practice analytics dashboard.',
    canonicalPath: '/admin/dashboard',
    ogType: 'website',
    noIndex: true
  },
  not_found: {
    title: `Page Not Found | ${BRAND_NAME}`,
    description: 'The requested page could not be located. Explore our core tax preparation, accounting, and advisory services.',
    canonicalPath: '/404',
    ogType: 'website',
    noIndex: true
  }
};

export const SEOHead: React.FC = () => {
  const { currentPage } = useApp();

  useEffect(() => {
    const meta = PAGE_METADATA_MAP[currentPage] || PAGE_METADATA_MAP.home;
    const defaultOrigin = BRAND_WEBSITE_URL.replace(/\/$/, '');
    const origin = typeof window !== 'undefined' ? window.location.origin : defaultOrigin;
    const canonicalUrl =
      currentPage === 'pricing'
        ? PRICING_CATALOG_META.seo.canonicalUrl
        : `${origin}${meta.canonicalPath}`;
    const brandImageUrl =
      currentPage === 'founder'
        ? `${origin}${BRAND_ASSETS.destriaFounderPortrait}`
        : `${origin}${BRAND_ASSETS.destriaLogoOriginal}`;

    // 1. Update Document Title
    document.title = meta.title;

    // Helper to create or update meta tag
    const setMetaTag = (selector: string, attrName: string, attrValue: string, content: string) => {
      let el = document.querySelector(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrValue);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    // 2. Standard Meta Description & Robots
    setMetaTag('meta[name="description"]', 'name', 'description', meta.description);
    setMetaTag('meta[name="robots"]', 'name', 'robots', meta.noIndex ? 'noindex, nofollow' : 'index, follow');

    // 3. OpenGraph Tags
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', meta.title);
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', meta.description);
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    setMetaTag('meta[property="og:type"]', 'property', 'og:type', meta.ogType || 'website');
    setMetaTag('meta[property="og:site_name"]', 'property', 'og:site_name', COMPANY_BRANDING.displayName);
    setMetaTag('meta[property="og:image"]', 'property', 'og:image', brandImageUrl);

    // 4. Twitter Tags
    setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
    setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
    setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', brandImageUrl);

    // 5. Canonical Link
    let canonicalLink = document.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    // 6. Pricing Service & Offer Structured Data (JSON-LD) — strictly verified public pricing only
    const jsonLdId = 'destria-pricing-jsonld';
    const existingScript = document.getElementById(jsonLdId);
    if (currentPage === 'pricing') {
      const schemaPayload = {
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Tax Preparation, Business Advisory & Executive Financial Services',
        provider: {
          '@type': 'AccountingService',
          name: COMPANY_BRANDING.legalName,
          url: COMPANY_BRANDING.website,
          telephone: COMPANY_CONTACT.phoneE164,
          email: COMPANY_CONTACT.email,
        },
        url: PRICING_CATALOG_META.seo.canonicalUrl,
        description: PRICING_CATALOG_META.seo.description,
        areaServed: 'US',
        hasOfferCatalog: {
          '@type': 'OfferCatalog',
          name: 'Destria Tax Services Pricing Catalog',
          itemListElement: [
            ...PRINCIPAL_PACKAGES.map((pkg) => ({
              '@type': 'Offer',
              name: pkg.name,
              description: pkg.summary,
              priceCurrency: pkg.currency,
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                minPrice: (pkg.startingFeeCents / 100).toFixed(2),
                priceCurrency: pkg.currency,
                unitText: pkg.billingFrequency === 'monthly' ? 'MONTH' : 'RETURN',
              },
              url: `${PRICING_CATALOG_META.seo.canonicalUrl}#${pkg.detailAnchorId}`,
            })),
            ...STANDALONE_SERVICES.map((svc) => ({
              '@type': 'Offer',
              name: svc.name,
              description: svc.description,
              priceCurrency: svc.currency,
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                minPrice: (svc.startingFeeCents / 100).toFixed(2),
                priceCurrency: svc.currency,
                unitText: svc.billingUnitLabel,
              },
            })),
          ],
        },
      };
      const scriptEl = existingScript || document.createElement('script');
      scriptEl.id = jsonLdId;
      scriptEl.setAttribute('type', 'application/ld+json');
      scriptEl.textContent = JSON.stringify(schemaPayload);
      if (!existingScript) {
        document.head.appendChild(scriptEl);
      }
    } else if (existingScript) {
      existingScript.remove();
    }

  }, [currentPage]);

  return null;
};
