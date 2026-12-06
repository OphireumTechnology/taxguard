import React from 'react';
import { TaxStrategyRecord } from '../../../types';
import { STRATEGY_CATEGORIES_MAP } from '../../../data/taxStrategiesData';
import { STRATEGY_CATEGORY_VISUALS } from './strategyVisualAssets';
import { ArrowRight, Edit3, ShieldCheck } from 'lucide-react';

interface StrategyCategoryCardProps {
  strategy: TaxStrategyRecord;
  isStaff: boolean;
  shouldAnimate?: boolean;
  onViewDossier: (strategy: TaxStrategyRecord) => void;
  onEditStrategy: (strategy: TaxStrategyRecord) => void;
}

export const StrategyCategoryCard: React.FC<StrategyCategoryCardProps> = ({
  strategy,
  isStaff,
  onViewDossier,
  onEditStrategy,
}) => {
  const categoryMeta = STRATEGY_CATEGORIES_MAP[strategy.category];
  const visual = STRATEGY_CATEGORY_VISUALS[strategy.category];

  return (
    <article className="group flex flex-col rounded-2xl bg-[#091E36]/95 border border-slate-700/60 hover:border-[#D4A843]/55 overflow-hidden shadow-lg transition-all">
      {visual && (
        <div className="relative h-36 w-full overflow-hidden bg-[#06182B] border-b border-slate-700/50">
          <picture>
            <source srcSet={visual.webp} type="image/webp" />
            <img
              src={visual.jpg}
              alt={visual.alt}
              className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500"
              loading="lazy"
            />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-t from-[#091E36] via-[#091E36]/30 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E5B552] bg-[#06182B]/90 border border-[#D4A843]/40 px-2.5 py-1 rounded-md">
              {categoryMeta?.label ?? strategy.category}
            </span>
            <span className="text-[10px] font-mono text-slate-300 bg-[#06182B]/90 border border-slate-700/70 px-2 py-0.5 rounded">
              {strategy.officialAuthority.codeCitation}
            </span>
          </div>
        </div>
      )}

      <div className="flex-1 p-5 flex flex-col justify-between space-y-4">
        <div className="space-y-2.5">
          <h3 className="font-serif text-lg font-bold text-[#F8FAFC] leading-snug">
            {strategy.strategyName}
          </h3>
          <p className="text-xs text-[#A9B7C8] leading-relaxed line-clamp-3">
            {strategy.plainLanguageSummary}
          </p>
          <div className="pt-1 text-[11px] text-slate-400">
            <span className="text-slate-500">Taxpayer:</span>{' '}
            <span className="text-slate-200">{strategy.eligibleTaxpayerType}</span>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-700/50 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onViewDossier(strategy)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E5B552] hover:text-white transition"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Open Strategy Dossier</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          {isStaff && (
            <button
              type="button"
              onClick={() => onEditStrategy(strategy)}
              aria-label={`Edit ${strategy.strategyName}`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D2745] border border-slate-700 text-[11px] text-slate-300 hover:text-white hover:border-[#D4A843]/50 transition"
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
