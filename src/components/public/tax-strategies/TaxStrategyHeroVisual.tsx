import React from 'react';
import { ShieldCheck, FileCheck2, Scale } from 'lucide-react';

export const TaxStrategyHeroVisual: React.FC<{ shouldAnimate?: boolean }> = ({
  shouldAnimate = true,
}) => (
  <div
    className={`relative rounded-2xl overflow-hidden border border-[#D4A843]/40 bg-[#081C34] shadow-2xl ${
      shouldAnimate ? '' : 'destria-motion-paused'
    }`}
  >
    <picture>
      <source srcSet="/images/tax-strategies/tax-strategies-hero.webp" type="image/webp" />
      <img
        src="/images/tax-strategies/tax-strategies-hero.jpg"
        alt="Destria Tax Strategy Advisory Workspace"
        className="w-full h-72 sm:h-80 object-cover opacity-85"
      />
    </picture>
    <div className="absolute inset-0 bg-gradient-to-t from-[#06182B] via-[#06182B]/45 to-transparent" />
    <div className="absolute bottom-4 left-4 right-4 grid grid-cols-3 gap-2 text-[11px]">
      <div className="rounded-lg bg-[#06182B]/90 border border-slate-700/70 p-2.5">
        <ShieldCheck className="w-3.5 h-3.5 text-[#E5B552] mb-1" />
        <p className="font-semibold text-white">IRC Verified</p>
        <p className="text-[10px] text-slate-400">Statutory citations</p>
      </div>
      <div className="rounded-lg bg-[#06182B]/90 border border-slate-700/70 p-2.5">
        <Scale className="w-3.5 h-3.5 text-[#E5B552] mb-1" />
        <p className="font-semibold text-white">16 Categories</p>
        <p className="text-[10px] text-slate-400">Entity &amp; personal</p>
      </div>
      <div className="rounded-lg bg-[#06182B]/90 border border-slate-700/70 p-2.5">
        <FileCheck2 className="w-3.5 h-3.5 text-[#E5B552] mb-1" />
        <p className="font-semibold text-white">CPA Sign-Off</p>
        <p className="text-[10px] text-slate-400">Human review gate</p>
      </div>
    </div>
  </div>
);
