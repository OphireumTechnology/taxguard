import React from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';

interface IndustriesHeroSectionProps {
  onBookConsultation: () => void;
  onJumpToSectors: () => void;
  shouldAnimate?: boolean;
}

export const IndustriesHeroSection: React.FC<IndustriesHeroSectionProps> = ({
  onBookConsultation,
  onJumpToSectors,
}) => {
  return (
    <section className="pt-14 pb-12 border-b border-[#1E3A5F] bg-gradient-to-b from-[#06182B] to-[#081F38]">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold tracking-[0.18em] uppercase text-[#E1BB60]">
            Specialized Commercial Sectors
          </div>
          <h1 className="font-serif text-3xl sm:text-5xl font-extrabold text-white leading-tight">
            Industry-Focused Tax &amp; Accounting Intelligence
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Tailored workpapers, depreciation frameworks, and compliance oversight calibrated to the operational realities of your sector.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onBookConsultation}
            className="px-5 py-3 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
          >
            <span>Schedule Industry Consultation</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onJumpToSectors}
            className="px-5 py-3 rounded-xl font-semibold text-xs text-white bg-[#0C2440] border border-[#1E3A5F] hover:border-[#D4A843]/50 inline-flex items-center gap-2"
          >
            <span>Browse 8 Sectors</span>
            <ArrowDown className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
