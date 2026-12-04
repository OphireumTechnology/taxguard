import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  PRINCIPAL_PACKAGES,
  STANDALONE_SERVICES,
  calculatePricingEstimate,
  type EstimatorInput,
  type PricingPackageConfig,
  type PrincipalPackageId,
  type StandaloneServiceItem,
} from '../../config/pricingCatalog';
import {
  buildDraftFromEstimator,
  buildDraftFromPackage,
  buildDraftFromStandaloneService,
  savePricingConsultationDraft,
} from '../../config/pricingConsultationBridge';
import { PricingHeroSection } from './pricing/PricingHeroSection';
import {
  PackageDetailsSection,
  PricingPackagesSection,
} from './pricing/PricingPackagesSection';
import { PackageComparisonSection } from './pricing/PackageComparisonSection';
import { StandaloneCatalogSection } from './pricing/StandaloneCatalogSection';
import { InteractiveCostEstimator } from './pricing/InteractiveCostEstimator';
import { EngagementTermsFaqSection } from './pricing/EngagementTermsFaqSection';

const INITIAL_ESTIMATOR_INPUT: EstimatorInput = {
  selectedPackageId: 'plan_business_advisory',
  selectedServiceIds: [],
  additionalBusinessEntities: 0,
  additionalStateReturns: 0,
  form1099Count: 0,
  bookkeepingCleanupMonths: 0,
  taxStrategyHours: 0,
  executiveConsultHours: 0,
};

function scrollToSection(id: string): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  if (!el) return;
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
}

export const PricingPage: React.FC = () => {
  const { setCurrentPage } = useApp();
  const [selectedPackageId, setSelectedPackageId] = useState<PrincipalPackageId>(
    'plan_business_advisory'
  );
  const [activeAnchor, setActiveAnchor] = useState<string>('pricing-packages');
  const [estimatorInput, setEstimatorInput] = useState<EstimatorInput>(INITIAL_ESTIMATOR_INPUT);

  const breakdown = useMemo(() => calculatePricingEstimate(estimatorInput), [estimatorInput]);

  // Sync sticky section indicator on scroll
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = [
      'pricing-packages',
      'pricing-comparison',
      'pricing-package-details',
      'pricing-catalog',
      'pricing-estimator',
      'pricing-terms',
    ];
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveAnchor(visible[0].target.id);
        }
      },
      { rootMargin: '-20% 0px -60% 0px', threshold: 0.01 }
    );
    sectionIds.forEach((id) => {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, []);

  const handleSelectPackage = (id: PrincipalPackageId) => {
    setSelectedPackageId(id);
    setEstimatorInput((prev) => ({ ...prev, selectedPackageId: id }));
  };

  const handleUpdateEstimator = (patch: Partial<EstimatorInput>) => {
    setEstimatorInput((prev) => {
      const next = { ...prev, ...patch };
      if (patch.selectedPackageId) {
        setSelectedPackageId(patch.selectedPackageId);
      }
      return next;
    });
  };

  const handleToggleCatalogService = (service: StandaloneServiceItem) => {
    setEstimatorInput((prev) => {
      const exists = prev.selectedServiceIds.includes(service.id);
      const nextIds = exists
        ? prev.selectedServiceIds.filter((id) => id !== service.id)
        : [...prev.selectedServiceIds, service.id];

      const next: EstimatorInput = { ...prev, selectedServiceIds: nextIds };

      // Keep quantity-based services synchronized with estimator steppers so toggling never double-charges
      if (service.estimatorQuantityKind === 'entities') {
        next.additionalBusinessEntities = exists ? 0 : Math.max(1, prev.additionalBusinessEntities);
      } else if (service.estimatorQuantityKind === 'states') {
        next.additionalStateReturns = exists ? 0 : Math.max(1, prev.additionalStateReturns);
      } else if (service.estimatorQuantityKind === 'forms_1099') {
        next.form1099Count = exists ? 0 : Math.max(1, prev.form1099Count);
      } else if (service.estimatorQuantityKind === 'cleanup_months') {
        next.bookkeepingCleanupMonths = exists ? 0 : Math.max(1, prev.bookkeepingCleanupMonths);
      } else if (service.estimatorQuantityKind === 'tax_strategy_hours') {
        next.taxStrategyHours = exists ? 0 : Math.max(1, prev.taxStrategyHours);
      } else if (service.estimatorQuantityKind === 'executive_hours') {
        next.executiveConsultHours = exists ? 0 : Math.max(1, prev.executiveConsultHours);
      }

      return next;
    });
  };

  const handleRequestPackageConsultation = (pkg: PricingPackageConfig) => {
    savePricingConsultationDraft(buildDraftFromPackage(pkg));
    setCurrentPage('book_consultation');
  };

  const handleSecondaryPackageAction = (pkg: PricingPackageConfig) => {
    if (pkg.id === 'plan_business_advisory') {
      handleRequestPackageConsultation(pkg);
      return;
    }
    setSelectedPackageId(pkg.id);
    scrollToSection(pkg.detailAnchorId);
  };

  const handleEstimateWithPackage = (pkg: PricingPackageConfig) => {
    setSelectedPackageId(pkg.id);
    setEstimatorInput((prev) => ({ ...prev, selectedPackageId: pkg.id }));
    scrollToSection('pricing-estimator');
  };

  const handleRequestStandaloneService = (service: StandaloneServiceItem) => {
    savePricingConsultationDraft(buildDraftFromStandaloneService(service));
    setCurrentPage('book_consultation');
  };

  const handleRequestEstimatorConsultation = () => {
    const selectedNames: string[] = [];
    if (estimatorInput.additionalBusinessEntities > 0) {
      selectedNames.push(
        `Additional business entities (${estimatorInput.additionalBusinessEntities})`
      );
    }
    if (estimatorInput.additionalStateReturns > 0) {
      selectedNames.push(`Additional state returns (${estimatorInput.additionalStateReturns})`);
    }
    if (estimatorInput.form1099Count > 0) {
      selectedNames.push(`1099 filings (${estimatorInput.form1099Count} forms)`);
    }
    if (estimatorInput.bookkeepingCleanupMonths > 0) {
      selectedNames.push(`Bookkeeping cleanup (${estimatorInput.bookkeepingCleanupMonths} mo)`);
    }
    if (estimatorInput.taxStrategyHours > 0) {
      selectedNames.push(`Tax strategy consultation (${estimatorInput.taxStrategyHours} hr)`);
    }
    if (estimatorInput.executiveConsultHours > 0) {
      selectedNames.push(`Executive consultation (${estimatorInput.executiveConsultHours} hr)`);
    }

    for (const id of estimatorInput.selectedServiceIds) {
      const svc = STANDALONE_SERVICES.find((s) => s.id === id);
      if (svc && !svc.estimatorQuantityKind) {
        selectedNames.push(svc.name);
      }
    }

    savePricingConsultationDraft(buildDraftFromEstimator(breakdown, selectedNames));
    setCurrentPage('book_consultation');
  };

  const handleGeneralConsultation = () => {
    const activePkg =
      PRINCIPAL_PACKAGES.find((p) => p.id === selectedPackageId) ?? PRINCIPAL_PACKAGES[1];
    savePricingConsultationDraft(buildDraftFromPackage(activePkg));
    setCurrentPage('book_consultation');
  };

  return (
    <div className="min-h-screen bg-[#06182B] text-[#F8FAFC] selection:bg-[#D4A843]/25 selection:text-white">
      {/* 1. Premium Animated Hero & Sticky Desktop Navigation */}
      <PricingHeroSection
        onExplorePlans={() => scrollToSection('pricing-packages')}
        onScheduleConsultation={handleGeneralConsultation}
        activeAnchor={activeAnchor}
        onSelectAnchor={(id) => {
          setActiveAnchor(id);
          scrollToSection(id);
        }}
      />

      {/* 2. Three Principal Pricing Packages */}
      <PricingPackagesSection
        selectedPackageId={selectedPackageId}
        onSelectPackage={handleSelectPackage}
        onPrimaryAction={handleRequestPackageConsultation}
        onSecondaryAction={handleSecondaryPackageAction}
      />

      {/* 3. Interactive Package Comparison */}
      <PackageComparisonSection
        selectedPackageId={selectedPackageId}
        onSelectPackage={handleSelectPackage}
      />

      {/* 4, 5 & 6. Individual Essential, Business Advisory & Premium Family Office Details */}
      <PackageDetailsSection
        activeDetailId={selectedPackageId}
        onChangeActiveDetail={handleSelectPackage}
        onRequestPackage={handleRequestPackageConsultation}
        onEstimateWithPackage={handleEstimateWithPackage}
      />

      {/* 7. Complete Standalone & Add-On Service Catalog */}
      <StandaloneCatalogSection
        selectedPackageId={estimatorInput.selectedPackageId}
        selectedServiceIds={estimatorInput.selectedServiceIds}
        onToggleServiceInEstimate={handleToggleCatalogService}
        onRequestService={handleRequestStandaloneService}
        onJumpToEstimator={() => scrollToSection('pricing-estimator')}
      />

      {/* 8. Interactive Service Cost Estimator */}
      <InteractiveCostEstimator
        input={estimatorInput}
        breakdown={breakdown}
        onChangeInput={handleUpdateEstimator}
        onRemoveServiceId={(id) =>
          setEstimatorInput((prev) => ({
            ...prev,
            selectedServiceIds: prev.selectedServiceIds.filter((item) => item !== id),
          }))
        }
        onReset={() => {
          setEstimatorInput(INITIAL_ESTIMATOR_INPUT);
          setSelectedPackageId('plan_business_advisory');
        }}
        onRequestPersonalizedConsultation={handleRequestEstimatorConsultation}
      />

      {/* 9, 10, 11 & 12. Engagement Terms, FAQ Accordion, Disclosures & Closing CTA */}
      <EngagementTermsFaqSection
        onScheduleConsultation={handleRequestEstimatorConsultation}
        onJumpToEstimator={() => scrollToSection('pricing-estimator')}
      />
    </div>
  );
};
