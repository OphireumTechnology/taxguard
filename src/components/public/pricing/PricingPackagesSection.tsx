import React from 'react';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import {
  PRINCIPAL_PACKAGES,
  type PricingPackageConfig,
  type PrincipalPackageId,
} from '../../../config/pricingCatalog';

interface PricingPackagesSectionProps {
  selectedPackageId: PrincipalPackageId;
  onSelectPackage: (id: PrincipalPackageId) => void;
  onPrimaryAction: (pkg: PricingPackageConfig) => void;
  onSecondaryAction: (pkg: PricingPackageConfig) => void;
}

export const PricingPackagesSection: React.FC<PricingPackagesSectionProps> = ({
  selectedPackageId,
  onSelectPackage,
  onPrimaryAction,
  onSecondaryAction,
}) => {
  return (
    <section id="pricing-packages" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8 scroll-mt-24">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-widest text-[#E5B552]">Core Tiers</p>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">Principal Engagement Packages</h2>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {PRINCIPAL_PACKAGES.map((pkg) => {
          const isSelected = selectedPackageId === pkg.id;
          return (
            <div
              key={pkg.id}
              onClick={() => onSelectPackage(pkg.id)}
              className={`rounded-3xl p-7 border transition-all flex flex-col justify-between gap-6 cursor-pointer ${
                pkg.highlighted || isSelected
                  ? 'bg-[#0E294A] border-[#E5B552] shadow-2xl'
                  : 'bg-[#0C2440]/85 border-[#1E3A5F] hover:border-[#D4A843]/50'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-xl font-bold text-white">{pkg.name}</h3>
                  {pkg.highlighted && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E5B552]/20 text-[#E5B552] text-[10px] font-bold uppercase">
                      Most Popular
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#E5B552] font-medium">{pkg.tagline}</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs text-slate-400">Starting at</span>
                  <span className="text-3xl font-extrabold text-white">
                    ${(pkg.startingFeeCents / 100).toLocaleString()}
                  </span>
                  <span className="text-xs text-slate-400">
                    / {pkg.billingFrequency === 'monthly' ? 'month' : 'return'}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{pkg.summary}</p>
                <ul className="space-y-2 pt-2 border-t border-slate-700/60">
                  {pkg.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-slate-200">
                      <CheckCircle2 className="w-4 h-4 text-[#E5B552] shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPrimaryAction(pkg);
                  }}
                  className="w-full py-3 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] inline-flex items-center justify-center gap-2"
                >
                  <span>Request Proposal</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSecondaryAction(pkg);
                  }}
                  className="w-full py-2.5 rounded-xl font-semibold text-xs text-slate-200 bg-[#071A2E] border border-slate-700 hover:border-[#D4A843]/50"
                >
                  View Package Scope
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

interface PackageDetailsSectionProps {
  activeDetailId: PrincipalPackageId;
  onChangeActiveDetail: (id: PrincipalPackageId) => void;
  onRequestPackage: (pkg: PricingPackageConfig) => void;
  onEstimateWithPackage: (pkg: PricingPackageConfig) => void;
}

export const PackageDetailsSection: React.FC<PackageDetailsSectionProps> = ({
  activeDetailId,
  onChangeActiveDetail,
  onRequestPackage,
  onEstimateWithPackage,
}) => {
  const activePkg = PRINCIPAL_PACKAGES.find((p) => p.id === activeDetailId) ?? PRINCIPAL_PACKAGES[1];
  return (
    <section id="pricing-package-details" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 scroll-mt-24">
      <div className="flex flex-wrap gap-2">
        {PRINCIPAL_PACKAGES.map((pkg) => (
          <button
            key={pkg.id}
            type="button"
            onClick={() => onChangeActiveDetail(pkg.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border ${
              pkg.id === activePkg.id
                ? 'bg-[#D4A843] text-[#071D3A] border-[#D4A843]'
                : 'bg-[#0C2440] text-slate-200 border-[#1E3A5F]'
            }`}
          >
            {pkg.name}
          </button>
        ))}
      </div>
      <div id={activePkg.detailAnchorId} className="rounded-3xl bg-[#0C2440] border border-[#1E3A5F] p-7 sm:p-9 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-serif text-2xl font-bold text-white">{activePkg.name}</h3>
            <p className="text-xs text-[#E5B552] mt-1">{activePkg.tagline}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onEstimateWithPackage(activePkg)}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#071A2E] border border-[#1E3A5F]"
            >
              Configure in Estimator
            </button>
            <button
              type="button"
              onClick={() => onRequestPackage(activePkg)}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552]"
            >
              Schedule Scope Review
            </button>
          </div>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{activePkg.summary}</p>
      </div>
    </section>
  );
};
