import React from 'react';
import { Check, Minus } from 'lucide-react';
import { PRINCIPAL_PACKAGES, type PrincipalPackageId } from '../../../config/pricingCatalog';

interface PackageComparisonSectionProps {
  selectedPackageId: PrincipalPackageId;
  onSelectPackage: (id: PrincipalPackageId) => void;
}

const ROWS = [
  { label: 'Federal & Primary State Return', values: [true, true, true] },
  { label: 'Encrypted Client Vault & OCR Intake', values: [true, true, true] },
  { label: 'Business Entity Return (1120-S / 1065)', values: [false, true, true] },
  { label: 'Monthly Book-to-Tax Reconciliation', values: [false, true, true] },
  { label: 'Multi-Entity & Trust Coordination', values: [false, false, true] },
  { label: 'Priority IRS Audit Representation', values: [false, false, true] },
];

export const PackageComparisonSection: React.FC<PackageComparisonSectionProps> = ({
  selectedPackageId,
  onSelectPackage,
}) => {
  return (
    <section id="pricing-comparison" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6 scroll-mt-24">
      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">Package Feature Comparison</h2>
      <div className="overflow-x-auto rounded-2xl border border-[#1E3A5F] bg-[#0C2440]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#1E3A5F] bg-[#071A2E]">
              <th className="p-4 text-slate-300 font-semibold">Included Deliverable</th>
              {PRINCIPAL_PACKAGES.map((pkg) => (
                <th key={pkg.id} className="p-4 text-center">
                  <button
                    type="button"
                    onClick={() => onSelectPackage(pkg.id)}
                    className={`font-bold ${
                      selectedPackageId === pkg.id ? 'text-[#E5B552]' : 'text-white'
                    }`}
                  >
                    {pkg.name}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-b border-[#1E3A5F]/60">
                <td className="p-4 text-slate-200 font-medium">{row.label}</td>
                {row.values.map((v, idx) => (
                  <td key={idx} className="p-4 text-center">
                    {v ? (
                      <Check className="w-4 h-4 text-[#E5B552] mx-auto" />
                    ) : (
                      <Minus className="w-4 h-4 text-slate-600 mx-auto" />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
