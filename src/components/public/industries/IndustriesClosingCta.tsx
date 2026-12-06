import React from 'react';
import { ArrowRight } from 'lucide-react';

interface IndustriesClosingCtaProps {
  onBookConsultation: () => void;
  onExploreStrategies: () => void;
  shouldAnimate?: boolean;
}

export const IndustriesClosingCta: React.FC<IndustriesClosingCtaProps> = ({
  onBookConsultation,
  onExploreStrategies,
}) => {
  return (
    <section className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8">
      <div className="rounded-3xl bg-gradient-to-r from-[#0C2440] to-[#071A2E] border border-[#D4A843]/40 p-8 sm:p-12 text-center space-y-5">
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">
          Need Sector-Specific Tax &amp; Bookkeeping Governance?
        </h2>
        <p className="text-sm text-slate-300 max-w-2xl mx-auto">
          Connect with our advisory practice to design a compliant chart of accounts and proactive tax strategy for your industry.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onBookConsultation}
            className="px-6 py-3.5 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
          >
            <span>Book Confidential Consultation</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onExploreStrategies}
            className="px-6 py-3.5 rounded-xl font-semibold text-xs text-white bg-[#071A2E] border border-slate-700 hover:border-[#D4A843]/50"
          >
            Explore Tax Strategies Catalog
          </button>
        </div>
      </div>
    </section>
  );
};
