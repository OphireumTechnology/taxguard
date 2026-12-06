import React from 'react';
import { CheckCircle2, FileText, AlertTriangle, ArrowRight } from 'lucide-react';
import type { IndustrySolutionRecord } from '../../../types';

interface IndustryDetailPanelProps {
  industry: IndustrySolutionRecord;
  icon: React.ElementType;
  onBookConsultation: () => void;
  onViewPricing: () => void;
  onViewStrategies: () => void;
  shouldAnimate?: boolean;
}

export const IndustryDetailPanel: React.FC<IndustryDetailPanelProps> = ({
  industry,
  icon: Icon,
  onBookConsultation,
  onViewPricing,
  onViewStrategies,
}) => {
  return (
    <section className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8">
      <div className="rounded-3xl bg-[#0C2440] border border-[#D4A843]/40 p-7 sm:p-10 space-y-8 shadow-2xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-[#1E3A5F] pb-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#E5B552]">
              <Icon className="w-4 h-4" />
              <span>Sector Practice Blueprint</span>
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">{industry.name}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">{industry.overview}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {industry.keyForms.map((f) => (
              <span key={f} className="px-3 py-1 rounded-lg bg-[#071A2E] border border-[#1E3A5F] text-xs font-mono text-[#E5B552]">
                {f}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-5 rounded-2xl bg-[#071A2E] border border-slate-700/70 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Key Tax Challenges
            </h3>
            <ul className="space-y-2 text-xs text-slate-300">
              {industry.taxChallenges.map((c) => (
                <li key={c} className="leading-relaxed">• {c}</li>
              ))}
            </ul>
          </div>

          <div className="p-5 rounded-2xl bg-[#071A2E] border border-slate-700/70 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#E5B552] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Advisory Solutions
            </h3>
            <ul className="space-y-2 text-xs text-slate-300">
              {industry.advisorySolutions.map((s) => (
                <li key={s} className="leading-relaxed">• {s}</li>
              ))}
            </ul>
          </div>

          <div className="p-5 rounded-2xl bg-[#071A2E] border border-slate-700/70 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-2">
              <FileText className="w-4 h-4" />
              Bookkeeping Focus
            </h3>
            <ul className="space-y-2 text-xs text-slate-300">
              {industry.bookkeepingFocus.map((b) => (
                <li key={b} className="leading-relaxed">• {b}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={onBookConsultation}
            className="px-5 py-3 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center gap-2"
          >
            <span>Discuss Your {industry.name} Needs</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onViewPricing}
            className="px-5 py-3 rounded-xl font-semibold text-xs text-white bg-[#071A2E] border border-slate-700 hover:border-[#D4A843]/50"
          >
            View Engagement Pricing
          </button>
          <button
            type="button"
            onClick={onViewStrategies}
            className="px-5 py-3 rounded-xl font-semibold text-xs text-slate-200 bg-[#071A2E] border border-slate-700 hover:border-[#D4A843]/50"
          >
            Explore Tax Strategies
          </button>
        </div>
      </div>
    </section>
  );
};
