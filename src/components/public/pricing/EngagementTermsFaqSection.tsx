import React from 'react';
import { ArrowRight } from 'lucide-react';

interface EngagementTermsFaqSectionProps {
  onScheduleConsultation: () => void;
  onJumpToEstimator: () => void;
}

export const EngagementTermsFaqSection: React.FC<EngagementTermsFaqSectionProps> = ({
  onScheduleConsultation,
  onJumpToEstimator,
}) => {
  const items = [
    {
      q: 'When are fees finalized?',
      a: 'All fees are confirmed in a formal written engagement letter after reviewing your prior-year return and entity structure.',
    },
    {
      q: 'Is payment collected on this website?',
      a: 'No. Consultations are scheduled first so our team can verify exact scope before issuing an engagement invoice.',
    },
  ];
  return (
    <section id="pricing-terms" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6 scroll-mt-24">
      <h2 className="font-serif text-2xl font-bold text-white">Engagement Terms &amp; Billing FAQ</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item) => (
          <div key={item.q} className="p-5 rounded-2xl bg-[#0C2440] border border-[#1E3A5F] space-y-2">
            <h3 className="font-semibold text-sm text-[#E5B552]">{item.q}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          onClick={onScheduleConsultation}
          className="px-5 py-3 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
        >
          <span>Schedule Consultation</span>
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onJumpToEstimator}
          className="px-5 py-3 rounded-xl font-semibold text-xs text-white bg-[#0C2440] border border-[#1E3A5F]"
        >
          Back to Estimator
        </button>
      </div>
    </section>
  );
};
