import React from 'react';

export interface ServiceOfferingItem {
  id: string;
  index: string;
  title: string;
  desc: string;
  icon: React.ElementType;
  badge?: string;
}

interface ServiceOfferingCardProps {
  item: ServiceOfferingItem;
  shouldAnimate?: boolean;
}

export const ServiceOfferingCard: React.FC<ServiceOfferingCardProps> = ({ item }) => {
  const Icon = item.icon;
  return (
    <div className="p-6 rounded-2xl bg-[#0C2440]/85 border border-slate-700/80 hover:border-[#D4A843]/60 transition-all flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="w-10 h-10 rounded-xl bg-[#071A2E] border border-slate-700 flex items-center justify-center text-[#E5B552]">
          <Icon className="w-5 h-5" />
        </div>
        <span className="font-mono text-xs text-slate-400">{item.index}</span>
      </div>
      <h3 className="font-serif text-lg font-bold text-white">{item.title}</h3>
      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{item.desc}</p>
    </div>
  );
};
