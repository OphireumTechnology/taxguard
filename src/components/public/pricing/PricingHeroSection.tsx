import React from 'react';
import { ArrowDown, Calendar } from 'lucide-react';

interface PricingHeroSectionProps {
  onExplorePlans: () => void;
  onScheduleConsultation: () => void;
  activeAnchor: string;
  onSelectAnchor: (id: string) => void;
}

const ANCHORS = [
  { id: 'pricing-packages', label: 'Packages' },
  { id: 'pricing-comparison', label: 'Comparison' },
  { id: 'pricing-catalog', label: 'Add-Ons' },
  { id: 'pricing-estimator', label: 'Estimator' },
  { id: 'pricing-terms', label: 'FAQ' },
];

export const PricingHeroSection: React.FC<PricingHeroSectionProps> = ({
  onExplorePlans,
  onScheduleConsultation,
  activeAnchor,
  onSelectAnchor,
}) => {
  return (
    <section className="pt-14 pb-10 border-b border-[#1E3A5F] bg-gradient-to-b from-[#06182B] to-[#081F38]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold uppercase tracking-[0.18em] text-[#E5B552]">
            Transparent Fee Architecture
          </div>
          <h1 className="font-serif text-3xl sm:text-5xl font-extrabold text-white leading-tight">
            Clear Engagement Pricing &amp; Interactive Scope Estimator
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Every engagement is formally scoped in writing prior to billing. Explore our core packages or configure an estimate below.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={onExplorePlans}
              className="px-5 py-3 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
            >
              <span>Explore Packages</span>
              <ArrowDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onScheduleConsultation}
              className="px-5 py-3 rounded-xl font-semibold text-xs text-white bg-[#0C2440] border border-[#1E3A5F] hover:border-[#D4A843]/50 inline-flex items-center gap-2"
            >
              <Calendar className="w-4 h-4 text-[#E5B552]" />
              <span>Request Formal Proposal</span>
            </button>
          </div>
        </div>

        <nav aria-label="Pricing sections" className="flex flex-wrap gap-2">
          {ANCHORS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelectAnchor(a.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeAnchor === a.id
                  ? 'bg-[#D4A843] text-[#071D3A] font-semibold'
                  : 'bg-[#0C2440] text-slate-300 hover:text-white border border-[#1E3A5F]'
              }`}
            >
              {a.label}
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
};
