import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  ADDITIONAL_ENGAGEMENT_TERMS,
  ENGAGEMENT_TERMS_SUMMARY,
  PRICING_FAQS,
  PROFESSIONAL_DISCLOSURES,
} from '../../../config/pricingCatalog';
import { COMPANY_CONTACT, COMPANY_MAILTO_HREF } from '../../../config/companyBranding';

interface EngagementTermsFaqSectionProps {
  onScheduleConsultation: () => void;
  onJumpToEstimator: () => void;
}

/**
 * Sections 9, 10, 11 & 12:
 * - Expandable Engagement Terms & Onboarding Fees
 * - Animated Accessible FAQ Accordion (13 required questions)
 * - Professional Service Disclosures
 * - Consultation & Engagement Call-to-Action
 */
export const EngagementTermsFaqSection: React.FC<EngagementTermsFaqSectionProps> = ({
  onScheduleConsultation,
  onJumpToEstimator,
}) => {
  const [termsExpanded, setTermsExpanded] = useState(true);
  const [openFaqId, setOpenFaqId] = useState<string | null>(PRICING_FAQS[0]?.id ?? null);

  return (
    <div className="space-y-20 pt-20">
      {/* Section 9 — Engagement Terms & Onboarding Fees */}
      <section
        id="pricing-terms"
        aria-labelledby="engagement-terms-heading"
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 scroll-mt-28"
      >
        <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8 border-b border-[rgba(148,163,184,0.16)] bg-[#0A203A]">
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
                Engagement &amp; Pricing Terms
              </p>
              <h2
                id="engagement-terms-heading"
                className="font-serif text-2xl sm:text-3xl font-bold text-white"
              >
                Onboarding Fees, Commitment Periods &amp; Scope Terms
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setTermsExpanded((prev) => !prev)}
              aria-expanded={termsExpanded}
              aria-controls="engagement-terms-panel"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#071A2E] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>{termsExpanded ? 'Collapse Terms' : 'Expand Terms'}</span>
              {termsExpanded ? (
                <ChevronUp aria-hidden="true" className="h-4 w-4 text-[#D4A843]" />
              ) : (
                <ChevronDown aria-hidden="true" className="h-4 w-4 text-[#D4A843]" />
              )}
            </button>
          </div>

          {termsExpanded && (
            <div
              id="engagement-terms-panel"
              className="px-6 py-6 sm:px-8 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              {/* Approved Pricing Summary Table */}
              <div className="lg:col-span-6">
                <h3 className="text-xs font-semibold tracking-wide text-[#D4A843] mb-3">
                  Engagement Fee Schedule (USD)
                </h3>
                <div className="rounded-xl border border-[rgba(148,163,184,0.16)] bg-[#071A2E] overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <caption className="sr-only">Summary of engagement and onboarding fees</caption>
                    <thead className="border-b border-[rgba(148,163,184,0.16)] bg-[#06182B]">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-xs font-semibold text-[#A9B7C8]">
                          Engagement Item
                        </th>
                        <th scope="col" className="px-4 py-3 text-right text-xs font-semibold text-[#A9B7C8]">
                          Starting Pricing
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(148,163,184,0.12)] text-sm">
                      {ENGAGEMENT_TERMS_SUMMARY.map((row) => (
                        <tr key={row.item}>
                          <td className="px-4 py-3 font-medium text-white">{row.item}</td>
                          <td className="px-4 py-3 text-right font-semibold text-[#E1BB60] tabular-nums">
                            {row.pricing}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Additional Standard Engagement Terms */}
              <div className="lg:col-span-6 space-y-3">
                <h3 className="text-xs font-semibold tracking-wide text-[#D4A843]">
                  Additional Engagement Terms
                </h3>
                <ul className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
                  {ADDITIONAL_ENGAGEMENT_TERMS.map((term) => (
                    <li key={term} className="flex items-start gap-2.5">
                      <FileText
                        aria-hidden="true"
                        className="mt-1 h-4 w-4 shrink-0 text-[#D4A843]"
                      />
                      <span>{term}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 10 — Frequently Asked Questions */}
      <section
        id="pricing-faq"
        aria-labelledby="pricing-faq-heading"
        className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 scroll-mt-28 space-y-8"
      >
        <div className="text-center space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
            Frequently Asked Questions
          </p>
          <h2
            id="pricing-faq-heading"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Answers on Packages, Scope &amp; Engagement Billing
          </h2>
          <p className="text-sm text-[#A9B7C8] max-w-2xl mx-auto">
            Direct answers reflecting our published starting rates, onboarding fees, and client security standards.
          </p>
        </div>

        <div className="space-y-3">
          {PRICING_FAQS.map((faq) => {
            const isOpen = openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className={`rounded-2xl border transition-colors ${
                  isOpen
                    ? 'border-[rgba(212,168,67,0.45)] bg-[#0D2745]'
                    : 'border-[rgba(148,163,184,0.18)] bg-[#0A203A] hover:border-[rgba(212,168,67,0.35)]'
                }`}
              >
                <h3>
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    aria-expanded={isOpen}
                    aria-controls={`${faq.id}-answer`}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-left"
                  >
                    <span className="font-serif text-base sm:text-lg font-bold text-white leading-snug">
                      {faq.question}
                    </span>
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#071A2E] text-[#D4A843] transition-transform duration-200"
                    >
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </span>
                  </button>
                </h3>

                {isOpen && (
                  <div
                    id={`${faq.id}-answer`}
                    className="border-t border-[rgba(148,163,184,0.14)] px-5 pb-5 pt-4 sm:px-6 text-sm text-[#A9B7C8] leading-relaxed destria-hero-enter"
                  >
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 11 — Professional Service Disclosures */}
      <section
        id="pricing-disclosures"
        aria-labelledby="professional-disclosures-heading"
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 scroll-mt-28"
      >
        <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#071A2E] p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-2.5 border-b border-[rgba(148,163,184,0.14)] pb-4">
            <Scale aria-hidden="true" className="h-5 w-5 text-[#D4A843]" />
            <h2
              id="professional-disclosures-heading"
              className="font-serif text-xl sm:text-2xl font-bold text-white"
            >
              Professional Service Disclosures
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {PROFESSIONAL_DISCLOSURES.map((item) => (
              <div key={item.title} className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-[#E1BB60]">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-[#A9B7C8] leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 12 — Consultation & Engagement Call-to-Action */}
      <section
        aria-labelledby="pricing-closing-cta-heading"
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pb-20"
      >
        <div className="relative overflow-hidden rounded-2xl border border-[rgba(212,168,67,0.45)] bg-gradient-to-r from-[#071A2E] via-[#0D2745] to-[#102D4F] p-8 sm:p-10 lg:p-12">
          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#D4A843]">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                <span>Personalized Scope &amp; Engagement Review</span>
              </div>
              <h2
                id="pricing-closing-cta-heading"
                className="font-serif text-3xl sm:text-4xl font-bold text-white leading-tight [text-wrap:balance]"
              >
                Ready for a Formal Engagement Proposal Tailored to Your Structure?
              </h2>
              <p className="text-sm sm:text-base text-[#A9B7C8] leading-relaxed">
                Schedule a confidential consultation with our Columbia, South Carolina practice. We review your tax posture, entity count, and reporting priorities before issuing a clear written engagement letter.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[#A9B7C8]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                  <span>Encrypted client portal for tax documents</span>
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <a href={COMPANY_CONTACT.phoneHref} className="hover:text-[#E1BB60] transition-colors">
                  {COMPANY_CONTACT.phoneDisplay}
                </a>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <a href={COMPANY_MAILTO_HREF} className="hover:text-[#E1BB60] transition-colors">
                  {COMPANY_CONTACT.email}
                </a>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <button
                type="button"
                onClick={onScheduleConsultation}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4A843] px-6 py-3.5 text-sm font-bold text-[#06182B] shadow-md shadow-[#D4A843]/15 hover:bg-[#E1BB60] transition-colors whitespace-nowrap"
              >
                <CalendarCheck aria-hidden="true" className="h-4 w-4" />
                <span>Schedule a Consultation</span>
              </button>
              <button
                type="button"
                onClick={onJumpToEstimator}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[rgba(212,168,67,0.45)] bg-[#071A2E]/80 px-6 py-3 text-xs font-semibold text-white hover:border-[#E1BB60] hover:bg-[#143657] transition-colors whitespace-nowrap"
              >
                <span>Open Service Cost Estimator</span>
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
