import React from 'react';
import { Building2, CreditCard, FileCheck2, Scale } from 'lucide-react';

export type ServiceCategoryId = 'individual' | 'business' | 'estate' | 'credit';

interface ServicesHeroSectionProps {
  activeCategory: ServiceCategoryId;
  onSelectCategory: (cat: ServiceCategoryId) => void;
  shouldAnimate?: boolean;
}

const CATEGORIES: Array<{ id: ServiceCategoryId; label: string; icon: React.ElementType }> = [
  { id: 'individual', label: 'Individual Tax', icon: FileCheck2 },
  { id: 'business', label: 'Business & Accounting', icon: Building2 },
  { id: 'estate', label: 'Estates & Protection', icon: Scale },
  { id: 'credit', label: 'Credit Solutions', icon: CreditCard },
];

export const ServicesHeroSection: React.FC<ServicesHeroSectionProps> = ({
  activeCategory,
  onSelectCategory,
}) => {
  return (
    <section className="relative pt-14 pb-12 border-b border-[#1E3A5F] bg-gradient-to-b from-[#06182B] to-[#081F38]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 space-y-8">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0D2340] border border-[#D4A843]/40 text-[#E5B552] text-xs font-semibold uppercase tracking-wider">
            Intelligent Tax &amp; Advisory Practice
          </div>
          <h1 className="font-serif text-3xl sm:text-5xl font-extrabold text-white leading-tight">
            Comprehensive Tax, Accounting &amp; Financial Protection
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Every engagement pairs AI-accelerated document intake and mathematical verification with licensed human practitioner oversight.
          </p>
        </div>

        <div className="flex flex-wrap gap-3" role="tablist" aria-label="Service categories">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all border ${
                  active
                    ? 'bg-gradient-to-r from-[#C99A35] to-[#E5B552] text-[#071D3A] border-[#E5B552] shadow-lg'
                    : 'bg-[#0C2440] text-slate-200 border-[#1E3A5F] hover:border-[#D4A843]/50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
