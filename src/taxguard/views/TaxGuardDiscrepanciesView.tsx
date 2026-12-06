import React from 'react';
import { ShieldCheck } from 'lucide-react';

export const TaxGuardDiscrepanciesView: React.FC<{ clientId?: string; taxYear?: number }> = ({
  clientId,
  taxYear,
}) => (
  <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-6 space-y-3 text-slate-200">
    <div className="flex items-center gap-2 text-[#E5B552]">
      <ShieldCheck className="w-5 h-5" />
      <h2 className="text-lg font-bold text-white">Discrepancies &amp; Reconciliation Exceptions</h2>
    </div>
    <p className="text-xs text-slate-400">
      No unresolved source-document discrepancies are currently recorded
      {clientId ? ` for client ${clientId}` : ''}
      {taxYear ? ` (${taxYear})` : ''}.
    </p>
  </div>
);
