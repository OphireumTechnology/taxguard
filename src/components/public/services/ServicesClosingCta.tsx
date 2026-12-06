import React from 'react';
import { ArrowRight } from 'lucide-react';

interface ServicesClosingCtaProps {
  onBookAppointment: () => void;
  onViewPricing: () => void;
  shouldAnimate?: boolean;
}

export const ServicesClosingCta: React.FC<ServicesClosingCtaProps> = ({
  onBookAppointment,
  onViewPricing,
}) => {
  return (
    <section className="rounded-3xl bg-[#0C2440] border border-[#1E3A5F] p-8 sm:p-12 text-center space-y-5">
      <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white">
        Ready to Align Your Tax &amp; Accounting Strategy?
      </h2>
      <p className="text-sm text-slate-300 max-w-2xl mx-auto">
        Schedule a confidential consultation or review transparent starting fees for individual and business engagements.
      </p>
      <div className="flex flex-wrap justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={onBookAppointment}
          className="px-6 py-3.5 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
        >
          <span>Schedule Consultation</span>
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onViewPricing}
          className="px-6 py-3.5 rounded-xl font-semibold text-xs text-white bg-[#071A2E] border border-slate-700 hover:border-[#D4A843]/60"
        >
          View Pricing &amp; Packages
        </button>
      </div>
    </section>
  );
};
