import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Filter,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  STANDALONE_CATEGORIES,
  STANDALONE_SERVICES,
  formatUsdFromCents,
  type PrincipalPackageId,
  type ServiceCategoryCode,
  type StandaloneServiceItem,
} from '../../../config/pricingCatalog';

interface StandaloneCatalogSectionProps {
  selectedPackageId: PrincipalPackageId | null;
  selectedServiceIds: string[];
  onToggleServiceInEstimate: (service: StandaloneServiceItem) => void;
  onRequestService: (service: StandaloneServiceItem) => void;
  onJumpToEstimator: () => void;
}

export const StandaloneCatalogSection: React.FC<StandaloneCatalogSectionProps> = ({
  selectedPackageId,
  selectedServiceIds,
  onToggleServiceInEstimate,
  onRequestService,
  onJumpToEstimator,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'ALL' | ServiceCategoryCode>('ALL');
  const [activeFormFilter, setActiveFormFilter] = useState<string>('ALL');
  const [expandedServiceIds, setExpandedServiceIds] = useState<string[]>([]);

  const taxFormOptions = useMemo(() => {
    const forms = Array.from(
      new Set(
        STANDALONE_SERVICES.map((svc) => svc.taxFormNumber).filter(
          (form): form is string => Boolean(form)
        )
      )
    );
    return forms.sort((a, b) => a.localeCompare(b));
  }, []);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STANDALONE_SERVICES.filter((svc) => {
      if (activeCategory !== 'ALL' && svc.categoryCode !== activeCategory) return false;
      if (activeFormFilter !== 'ALL' && svc.taxFormNumber !== activeFormFilter) return false;
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.scopeDetail.toLowerCase().includes(q) ||
        (svc.taxFormNumber?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [searchQuery, activeCategory, activeFormFilter]);

  const groupedByCategory = useMemo(() => {
    return STANDALONE_CATEGORIES.map((cat) => ({
      category: cat,
      services: filteredServices.filter((svc) => svc.categoryCode === cat.code),
    })).filter((group) => group.services.length > 0);
  }, [filteredServices]);

  const toggleDetails = (id: string) => {
    setExpandedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const resetFilters = () => {
    setSearchQuery('');
    setActiveCategory('ALL');
    setActiveFormFilter('ALL');
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' || activeCategory !== 'ALL' || activeFormFilter !== 'ALL';

  return (
    <section
      id="pricing-catalog"
      aria-labelledby="standalone-catalog-heading"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-20 scroll-mt-28 space-y-8"
    >
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[rgba(148,163,184,0.16)] pb-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
            Standalone &amp; Add-On Service Catalog
          </p>
          <h2
            id="standalone-catalog-heading"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Modular Tax, Entity, IRS Resolution &amp; Advisory Services
          </h2>
          <p className="text-sm text-[#A9B7C8] leading-relaxed">
            All displayed fees are starting fees in USD unless another billing unit is specified. Selecting a service adds it to your planning estimate only—nothing is charged online.
          </p>
        </div>

        {selectedServiceIds.length > 0 && (
          <button
            type="button"
            onClick={onJumpToEstimator}
            className="self-start lg:self-auto inline-flex items-center gap-2 rounded-xl border border-[rgba(212,168,67,0.45)] bg-[#0D2745] px-4 py-2.5 text-xs font-semibold text-[#E1BB60] hover:bg-[#143657] transition-colors whitespace-nowrap shrink-0"
          >
            <span>View {selectedServiceIds.length} Selected in Estimator</span>
          </button>
        )}
      </div>

      {/* Search & Filter Controls */}
      <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0A203A] p-4 sm:p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Search by Service Name / Description */}
          <div className="md:col-span-7">
            <label htmlFor="catalog-search-input" className="block text-xs font-medium text-[#A9B7C8] mb-1.5">
              Search services by name, schedule, or keyword
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
              />
              <input
                id="catalog-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search e.g. Schedule C, Form 1120-S, IRS notice, QuickBooks..."
                className="w-full rounded-xl border border-[rgba(148,163,184,0.24)] bg-[#071A2E] pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-400 focus:border-[#D4A843] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear service search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Filter by Tax Form Number */}
          <div className="md:col-span-5">
            <label htmlFor="catalog-form-filter" className="block text-xs font-medium text-[#A9B7C8] mb-1.5">
              Filter by tax form or schedule
            </label>
            <div className="relative">
              <Filter
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#D4A843]"
              />
              <select
                id="catalog-form-filter"
                value={activeFormFilter}
                onChange={(e) => setActiveFormFilter(e.target.value)}
                className="dark-select w-full rounded-xl border border-[rgba(148,163,184,0.24)] bg-[#071A2E] pl-10 pr-4 py-2.5 text-sm text-white focus:border-[#D4A843] focus:outline-none"
              >
                <option value="ALL">All forms &amp; non-form services</option>
                {taxFormOptions.map((form) => (
                  <option key={form} value={form}>
                    {form}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#A9B7C8]">
            <span>Filter by service category</span>
            <span className="tabular-nums">
              Showing <strong className="text-white">{filteredServices.length}</strong> of{' '}
              {STANDALONE_SERVICES.length} services
            </span>
          </div>
          <div
            role="group"
            aria-label="Filter catalog by service category"
            className="flex flex-wrap gap-1.5"
          >
            <button
              type="button"
              onClick={() => setActiveCategory('ALL')}
              aria-pressed={activeCategory === 'ALL'}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeCategory === 'ALL'
                  ? 'bg-[#D4A843] text-[#06182B]'
                  : 'bg-[#071A2E] text-slate-300 border border-[rgba(148,163,184,0.2)] hover:border-[#D4A843]/50 hover:text-white'
              }`}
            >
              All Categories
            </button>
            {STANDALONE_CATEGORIES.map((cat) => {
              const active = activeCategory === cat.code;
              return (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() => setActiveCategory(cat.code)}
                  aria-pressed={active}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#D4A843] text-[#06182B]'
                      : 'bg-[#071A2E] text-slate-300 border border-[rgba(148,163,184,0.2)] hover:border-[#D4A843]/50 hover:text-white'
                  }`}
                >
                  {cat.code}. {cat.shortTitle}
                </button>
              );
            })}
          </div>
        </div>

        {hasActiveFilters && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#E1BB60] hover:underline"
            >
              Reset all filters
            </button>
          </div>
        )}
      </div>

      {/* Categorized Service Cards */}
      {groupedByCategory.length === 0 ? (
        <div className="rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0A203A] p-10 text-center space-y-3">
          <p className="font-serif text-xl font-bold text-white">No matching services found</p>
          <p className="text-sm text-[#A9B7C8]">
            Adjust your search keywords or clear the active category and form filters.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-xl bg-[#D4A843] px-5 py-2.5 text-xs font-bold text-[#06182B] hover:bg-[#E1BB60] transition-colors"
          >
            Show All Services
          </button>
        </div>
      ) : (
        <div className="space-y-12">
          {groupedByCategory.map(({ category, services }) => (
            <div key={category.code} className="space-y-5 destria-hero-enter">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-[rgba(148,163,184,0.16)] pb-3">
                <div>
                  <h3 className="font-serif text-xl sm:text-2xl font-bold text-white">
                    Category {category.code} — {category.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#A9B7C8] mt-1">{category.description}</p>
                </div>
                <span className="text-xs text-[#94A3B8] tabular-nums shrink-0">
                  {services.length} {services.length === 1 ? 'service' : 'services'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {services.map((svc) => {
                  const isAdded = selectedServiceIds.includes(svc.id);
                  const isExpanded = expandedServiceIds.includes(svc.id);
                  const inclusionRule = selectedPackageId
                    ? svc.inclusionByPackage[selectedPackageId]
                    : null;

                  return (
                    <article
                      key={svc.id}
                      className={`flex flex-col justify-between rounded-2xl border p-5 sm:p-6 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 ${
                        isAdded
                          ? 'border-[#D4A843] bg-[#102D4F]'
                          : 'border-[rgba(148,163,184,0.18)] bg-[#0D2745] hover:border-[rgba(212,168,67,0.45)]'
                      }`}
                    >
                      <div className="space-y-3.5">
                        {/* Quiet unboxed metadata line */}
                        <div className="flex items-center justify-between gap-2 text-xs text-[#A9B7C8]">
                          <span>
                            {svc.taxFormNumber ? svc.taxFormNumber : `Category ${svc.categoryCode}`}
                          </span>
                          <span className="text-[#D4A843] font-medium">Starting fee</span>
                        </div>

                        <div>
                          <h4 className="font-serif text-lg font-bold text-white leading-snug">
                            {svc.name}
                          </h4>
                          <div className="mt-2 flex items-baseline gap-1.5">
                            <span className="text-xs text-[#A9B7C8]">Starting at</span>
                            <span className="font-serif text-2xl font-bold text-[#E1BB60] tabular-nums">
                              {formatUsdFromCents(svc.startingFeeCents)}
                            </span>
                            <span className="text-xs text-[#A9B7C8]">{svc.billingUnitLabel}</span>
                          </div>
                        </div>

                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                          {svc.description}
                        </p>

                        {/* Conditional Package Scope Notice */}
                        {inclusionRule && inclusionRule.behavior !== 'separate' && (
                          <p className="text-xs text-[#E1BB60] leading-relaxed border-t border-[rgba(212,168,67,0.2)] pt-2.5">
                            {inclusionRule.behavior === 'included'
                              ? 'Included within selected package scope — $0 added in estimator.'
                              : 'Scope-dependent with selected package — flagged for professional review.'}
                          </p>
                        )}

                        {/* Expandable Details */}
                        <div>
                          <button
                            type="button"
                            onClick={() => toggleDetails(svc.id)}
                            aria-expanded={isExpanded}
                            aria-controls={`${svc.id}-scope-detail`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#A9B7C8] hover:text-white transition-colors"
                          >
                            <span>{isExpanded ? 'Hide service details' : 'Service details'}</span>
                            {isExpanded ? (
                              <ChevronUp aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                            ) : (
                              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                            )}
                          </button>
                          {isExpanded && (
                            <p
                              id={`${svc.id}-scope-detail`}
                              className="mt-2 text-xs text-[#A9B7C8] leading-relaxed border-t border-[rgba(148,163,184,0.14)] pt-2.5"
                            >
                              {svc.scopeDetail}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="pt-5 mt-4 border-t border-[rgba(148,163,184,0.14)] flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleServiceInEstimate(svc)}
                          aria-pressed={isAdded}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                            isAdded
                              ? 'bg-[#D4A843] text-[#06182B] hover:bg-[#E1BB60]'
                              : 'bg-[#071A2E] text-white border border-[rgba(212,168,67,0.4)] hover:border-[#E1BB60] hover:bg-[#143657]'
                          }`}
                        >
                          {isAdded ? (
                            <>
                              <Check aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>In Estimate</span>
                            </>
                          ) : (
                            <>
                              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>Add to Estimate</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onRequestService(svc)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[rgba(148,163,184,0.25)] bg-transparent px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/60 hover:text-[#E1BB60] transition-colors whitespace-nowrap shrink-0"
                        >
                          <Send aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>Request</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
