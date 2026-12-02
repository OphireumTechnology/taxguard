import React from 'react';
import { AlertCircle } from 'lucide-react';

export interface TaxGuardDiscrepanciesViewProps {
  clientId?: string;
  taxYear?: number;
  [key: string]: unknown;
}

export const TaxGuardDiscrepanciesView: React.FC<TaxGuardDiscrepanciesViewProps> = ({
  taxYear,
}) => {
  return (
    <section className="max-w-3xl mx-auto py-6 px-4 space-y-4 text-sm text-slate-200">
      <div className="rounded-2xl bg-[#0D2745] border border-slate-700 p-5 space-y-2">
        <div className="flex items-center gap-2 text-[#D4A843] font-semibold">
          <AlertCircle className="w-4 h-4" />
          <span>Discrepancies &amp; Clarifications {taxYear ? `· TY ${taxYear}` : ''}</span>
        </div>
        <p className="text-slate-300">
          No active discrepancy flags are open for this tax year. Any reviewer findings requiring taxpayer clarification appear here and in your Document Requests queue.
        </p>
      </div>
    </section>
  );
};

export default TaxGuardDiscrepanciesView;
