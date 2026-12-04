import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Info, Minus } from 'lucide-react';
import {
  PACKAGE_COMPARISON_ROWS,
  PRINCIPAL_PACKAGES,
  formatUsdFromCents,
  type PrincipalPackageId,
} from '../../../config/pricingCatalog';

interface PackageComparisonSectionProps {
  selectedPackageId: PrincipalPackageId;
  onSelectPackage: (id: PrincipalPackageId) => void;
}

export const PackageComparisonSection: React.FC<PackageComparisonSectionProps> = ({
  selectedPackageId,
  onSelectPackage,
}) => {
  const [expandedRowIds, setExpandedRowIds] = useState<string[]>([]);
  const [openTooltipId, setOpenTooltipId] = useState<string | null>(null);

  const toggleRow = (id: string) => {
    setExpandedRowIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedPackage =
    PRINCIPAL_PACKAGES.find((p) => p.id === selectedPackageId) ?? PRINCIPAL_PACKAGES[1];

  const renderCellContent = (cell: {
    label: string;
    included: boolean;
    emphasis?: 'included' | 'scoped' | 'addon' | 'none';
  }) => {
    const isIncluded = cell.emphasis === 'included';
    const isNone = cell.emphasis === 'none';

    return (
      <div className="inline-flex items-center gap-2 text-xs sm:text-sm">
        {isIncluded ? (
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgba(212,168,67,0.16)] text-[#E1BB60] transition-transform duration-200"
          >
            <Check className="h-3.5 w-3.5" />
          </span>
        ) : isNone ? (
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-slate-500"
          >
            <Minus className="h-3.5 w-3.5" />
          </span>
        ) : null}
        <span
          className={
            isIncluded
              ? 'font-medium text-white tabular-nums'
              : isNone
                ? 'text-[#7F91A6]'
                : 'text-[#A9B7C8] tabular-nums'
          }
        >
          {cell.label}
        </span>
      </div>
    );
  };

  return (
    <section
      id="pricing-comparison"
      aria-labelledby="package-comparison-heading"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-20 scroll-mt-28 space-y-8"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[#D4A843]">
            Interactive Package Comparison
          </p>
          <h2
            id="package-comparison-heading"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Compare Engagement Coverage Side by Side
          </h2>
          <p className="text-sm text-[#A9B7C8]">
            Select any package heading to highlight its scope, or expand any row to review eligibility boundaries.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setExpandedRowIds((prev) =>
              prev.length === PACKAGE_COMPARISON_ROWS.length
                ? []
                : PACKAGE_COMPARISON_ROWS.map((r) => r.id)
            )
          }
          className="self-start md:self-auto rounded-lg border border-[rgba(148,163,184,0.24)] bg-[#0D2745] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {expandedRowIds.length === PACKAGE_COMPARISON_ROWS.length
            ? 'Collapse All Notes'
            : 'Expand All Notes'}
        </button>
      </div>

      {/* Desktop Accessible Table with Sticky Header */}
      <div className="hidden md:block rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0A203A] overflow-clip">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">
            Comparison of Individual Essential, Business Advisory, and Premium Family Office engagement packages
          </caption>
          <thead className="sticky top-[124px] z-20 bg-[#071A2E] border-b border-[rgba(148,163,184,0.22)]">
            <tr>
              <th
                scope="col"
                className="w-[31%] px-6 py-5 text-xs font-semibold tracking-wide text-[#A9B7C8]"
              >
                Service Category
              </th>
              {PRINCIPAL_PACKAGES.map((pkg) => {
                const isSelected = selectedPackageId === pkg.id;
                return (
                  <th
                    key={pkg.id}
                    scope="col"
                    className={`w-[23%] px-5 py-5 align-top transition-colors ${
                      isSelected ? 'bg-[#102D4F]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPackage(pkg.id)}
                      aria-pressed={isSelected}
                      className="w-full text-left space-y-1 group focus-visible:outline-none"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif text-base font-bold text-white group-hover:text-[#E1BB60] transition-colors">
                          {pkg.name}
                        </span>
                        {pkg.isPopular && (
                          <span className="text-[11px] font-semibold text-[#E1BB60]">
                            Popular
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#A9B7C8] tabular-nums">
                        Starting at{' '}
                        <strong className="text-[#E1BB60]">
                          {formatUsdFromCents(pkg.startingFeeCents)}
                        </strong>{' '}
                        {pkg.billingLabel}
                      </div>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-[rgba(148,163,184,0.14)]">
            {PACKAGE_COMPARISON_ROWS.map((row) => {
              const isExpanded = expandedRowIds.includes(row.id);
              const tooltipVisible = openTooltipId === row.id;

              return (
                <React.Fragment key={row.id}>
                  <tr className="hover:bg-[#0D2745]/75 transition-colors">
                    <th scope="row" className="px-6 py-4 font-medium text-sm text-white align-middle">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleRow(row.id)}
                          aria-expanded={isExpanded}
                          aria-controls={`${row.id}-detail`}
                          className="inline-flex items-center gap-2 text-left text-sm font-medium text-white hover:text-[#E1BB60] transition-colors"
                        >
                          {isExpanded ? (
                            <ChevronUp aria-hidden="true" className="h-4 w-4 text-[#D4A843] shrink-0" />
                          ) : (
                            <ChevronDown aria-hidden="true" className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <span>{row.category}</span>
                        </button>

                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenTooltipId((prev) => (prev === row.id ? null : row.id))
                            }
                            aria-label={`More information about ${row.category}`}
                            aria-expanded={tooltipVisible}
                            aria-controls={`${row.id}-tip`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-[#102D4F] hover:text-[#E1BB60] transition-colors"
                          >
                            <Info aria-hidden="true" className="h-3.5 w-3.5" />
                          </button>
                          {tooltipVisible && (
                            <div
                              id={`${row.id}-tip`}
                              role="note"
                              className="absolute left-0 top-8 z-30 w-64 rounded-xl border border-[rgba(212,168,67,0.4)] bg-[#06182B] p-3 text-xs text-slate-200 shadow-xl leading-relaxed"
                            >
                              {row.tooltip}
                            </div>
                          )}
                        </div>
                      </div>
                    </th>

                    <td
                      className={`px-5 py-4 align-middle transition-colors ${
                        selectedPackageId === 'plan_individual_essential' ? 'bg-[#102D4F]/75' : ''
                      }`}
                    >
                      {renderCellContent(row.individualEssential)}
                    </td>
                    <td
                      className={`px-5 py-4 align-middle transition-colors ${
                        selectedPackageId === 'plan_business_advisory' ? 'bg-[#102D4F]/75' : ''
                      }`}
                    >
                      {renderCellContent(row.businessAdvisory)}
                    </td>
                    <td
                      className={`px-5 py-4 align-middle transition-colors ${
                        selectedPackageId === 'plan_premium_family_office' ? 'bg-[#102D4F]/75' : ''
                      }`}
                    >
                      {renderCellContent(row.premiumFamilyOffice)}
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr id={`${row.id}-detail`} className="bg-[#071A2E]/90">
                      <td colSpan={4} className="px-6 py-3.5 text-xs sm:text-sm text-[#A9B7C8] leading-relaxed">
                        <span className="font-semibold text-[#E1BB60]">Scope note: </span>
                        {row.expandedDetail}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile-Friendly Accessible Comparison */}
      <div className="md:hidden space-y-4">
        <div
          role="tablist"
          aria-label="Choose a package to inspect"
          className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#071A2E] p-1 border border-[rgba(148,163,184,0.18)]"
        >
          {PRINCIPAL_PACKAGES.map((pkg) => {
            const active = selectedPackageId === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectPackage(pkg.id)}
                className={`rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors text-center ${
                  active
                    ? 'bg-[#D4A843] text-[#06182B]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {pkg.name.replace('Premium ', '')}
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl border border-[rgba(212,168,67,0.35)] bg-[#0D2745] divide-y divide-[rgba(148,163,184,0.14)]">
          <div className="p-4 flex items-center justify-between gap-2 bg-[#071A2E] rounded-t-2xl">
            <div>
              <div className="font-serif text-lg font-bold text-white">{selectedPackage.name}</div>
              <div className="text-xs text-[#E1BB60] tabular-nums">
                Starting at {formatUsdFromCents(selectedPackage.startingFeeCents)}{' '}
                {selectedPackage.billingLabel}
              </div>
            </div>
            <span className="text-xs text-[#A9B7C8]">{selectedPackage.engagementPeriod}</span>
          </div>

          {PACKAGE_COMPARISON_ROWS.map((row) => {
            const cell =
              selectedPackageId === 'plan_individual_essential'
                ? row.individualEssential
                : selectedPackageId === 'plan_business_advisory'
                  ? row.businessAdvisory
                  : row.premiumFamilyOffice;
            const isExpanded = expandedRowIds.includes(row.id);

            return (
              <div key={row.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleRow(row.id)}
                    aria-expanded={isExpanded}
                    className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-white"
                  >
                    {isExpanded ? (
                      <ChevronUp aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{row.category}</span>
                  </button>
                  <div className="text-right shrink-0">{renderCellContent(cell)}</div>
                </div>
                {isExpanded && (
                  <p className="text-xs text-[#A9B7C8] leading-relaxed pl-5">
                    {row.expandedDetail}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-[#A9B7C8] leading-relaxed">
        This comparison framework summarizes typical scope alignment. Where an item is marked &ldquo;Separately scoped,&rdquo; &ldquo;Add-on,&rdquo; or &ldquo;Customized,&rdquo; final inclusion and fee terms are confirmed in your signed engagement agreement.
      </p>
    </section>
  );
};
