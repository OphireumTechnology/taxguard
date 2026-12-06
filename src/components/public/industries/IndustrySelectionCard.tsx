import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { IndustrySolutionRecord } from '../../../types';

interface IndustrySelectionCardProps {
  industry: IndustrySolutionRecord;
  icon: React.ElementType;
  isSelected: boolean;
  onSelect: () => void;
  shouldAnimate?: boolean;
}

export const IndustrySelectionCard: React.FC<IndustrySelectionCardProps> = ({
  industry,
  icon: Icon,
  isSelected,
  onSelect,
}) => {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 ${
        isSelected
          ? 'bg-[#102D4F] border-[#E5B552] shadow-xl'
          : 'bg-[#0C2440]/80 border-slate-700/80 hover:border-[#D4A843]/50'
      }`}
    >
      <div className="space-y-3">
        <div className="w-10 h-10 rounded-xl bg-[#071A2E] border border-slate-700 flex items-center justify-center text-[#E5B552]">
          <Icon className="w-5 h-5" />
        </div>
        <h3 className="font-serif text-base font-bold text-white">{industry.name}</h3>
        <p className="text-xs text-slate-300 leading-relaxed">{industry.tagline}</p>
      </div>
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E5B552]">
        <span>{isSelected ? 'Viewing Sector Details' : 'Inspect Sector'}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </span>
    </button>
  );
};
