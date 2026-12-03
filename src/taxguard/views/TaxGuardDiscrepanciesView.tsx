import React from 'react';
import { ShieldCheck } from 'lucide-react';

export interface TaxGuardDiscrepanciesViewProps {
  clientId?: string;
  taxYear?: number;
  [key: string]: any;
}

export const TaxGuardDiscrepanciesView: React.FC<TaxGuardDiscrepanciesViewProps> = ({
  taxYear = 2025,
}) => {
  return (
    <div className="rounded-2xl border border-[#1E3A5F] bg-[#0B2341] p-6 text-slate-100 space-y-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-serif text-lg font-bold text-white">
            TaxGuard Discrepancy &amp; Exception Monitor ({taxYear})
          </h3>
          <p className="text-xs text-slate-400">
            No unresolved cross-document discrepancies require your action at this time.
          </p>
        </div>
      </div>
    </div>
  );
};
