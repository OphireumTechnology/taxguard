import React from 'react';
import { Plus, Check } from 'lucide-react';
import {
  STANDALONE_SERVICES,
  type PrincipalPackageId,
  type StandaloneServiceItem,
} from '../../../config/pricingCatalog';

interface StandaloneCatalogSectionProps {
  selectedPackageId: PrincipalPackageId;
  selectedServiceIds: string[];
  onToggleServiceInEstimate: (service: StandaloneServiceItem) => void;
  onRequestService: (service: StandaloneServiceItem) => void;
  onJumpToEstimator: () => void;
}

export const StandaloneCatalogSection: React.FC<StandaloneCatalogSectionProps> = ({
  selectedServiceIds,
  onToggleServiceInEstimate,
  onRequestService,
  onJumpToEstimator,
}) => {
  return (
    <section id="pricing-catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6 scroll-mt-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-widest text-[#E5B552]">Modular Add-Ons</p>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">Standalone &amp; Add-On Services</h2>
        </div>
        <button
          type="button"
          onClick={onJumpToEstimator}
          className="text-xs font-semibold text-[#E5B552] hover:underline"
        >
          Jump to Interactive Estimator →
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {STANDALONE_SERVICES.map((svc) => {
          const added = selectedServiceIds.includes(svc.id);
          return (
            <div key={svc.id} className="p-5 rounded-2xl bg-[#0C2440] border border-[#1E3A5F] flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#E5B552] font-semibold uppercase">
                  <span>{svc.category}</span>
                  <span>
                    ${(svc.startingFeeCents / 100).toLocaleString()} / {svc.billingUnitLabel.toLowerCase()}
                  </span>
                </div>
                <h3 className="font-serif text-base font-bold text-white">{svc.name}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{svc.description}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onToggleServiceInEstimate(svc)}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border ${
                    added
                      ? 'bg-[#D4A843]/20 text-[#E5B552] border-[#D4A843]'
                      : 'bg-[#071A2E] text-slate-200 border-slate-700'
                  }`}
                >
                  {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{added ? 'In Estimate' : 'Add to Estimate'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRequestService(svc)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold text-white bg-[#133860] hover:bg-[#194678]"
                >
                  Inquire
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
