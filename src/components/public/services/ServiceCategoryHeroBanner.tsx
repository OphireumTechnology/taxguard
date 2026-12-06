import React from 'react';
import { CheckCircle2 } from 'lucide-react';

interface ServiceCategoryHeroBannerProps {
  sectionNumber: string;
  title: string;
  description: string;
  categoryLabel: string;
  imageJpg: string;
  imageWebp: string;
  imageAlt: string;
  icon: React.ElementType;
  highlights: string[];
  shouldAnimate?: boolean;
}

export const ServiceCategoryHeroBanner: React.FC<ServiceCategoryHeroBannerProps> = ({
  sectionNumber,
  title,
  description,
  categoryLabel,
  imageJpg,
  imageWebp,
  imageAlt,
  icon: Icon,
  highlights,
}) => {
  return (
    <div className="rounded-3xl overflow-hidden bg-[#0C2440] border border-[#1E3A5F] grid grid-cols-1 lg:grid-cols-12 shadow-2xl">
      <div className="lg:col-span-7 p-7 sm:p-10 space-y-5">
        <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-widest text-[#E5B552]">
          <span>{sectionNumber}</span>
          <span>•</span>
          <span>{categoryLabel}</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#071A2E] border border-[#D4A843]/40 flex items-center justify-center text-[#E5B552]">
            <Icon className="w-5 h-5" />
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">{title}</h2>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{description}</p>
        <ul className="space-y-2 pt-2">
          {highlights.map((h) => (
            <li key={h} className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-200">
              <CheckCircle2 className="w-4 h-4 text-[#E5B552] shrink-0" />
              <span>{h}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="lg:col-span-5 relative min-h-[240px] bg-[#06182B]">
        <picture>
          <source srcSet={imageWebp} type="image/webp" />
          <img src={imageJpg} alt={imageAlt} className="w-full h-full object-cover" loading="lazy" />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C2440] via-transparent to-transparent lg:block hidden" />
      </div>
    </div>
  );
};
