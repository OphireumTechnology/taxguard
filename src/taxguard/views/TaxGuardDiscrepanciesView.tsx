import React from 'react';
import { AlertTriangle } from 'lucide-react';

export const TaxGuardDiscrepanciesView: React.FC<{ clientId?: string; taxYear?: number }> = ({ clientId, taxYear }) => {
  return (
    <section className="max-w-3xl mx-auto py-6 px-4 text-sm text-slate-200">
      <div className="rounded-2xl bg-[#0D2745] border border-slate-700 p-6 space-y-3">
        <div className="flex items-center gap-2 text-[#D4A843] font-bold">
          <AlertTriangle className="w-5 h-5" />
          <h2>TaxGuard Discrepancies &amp; Exceptions</h2>
        </div>
        <p className="text-slate-300">
          Authoritative exception tracking for {clientId ? `client ${clientId}` : 'this engagement'}
          {taxYear ? ` (TY ${taxYear})` : ''} is coordinated through your Stage 02 Clarification Requests and Stage 03 Review Queue.
        </p>
      </div>
    </section>
  );
};

export default TaxGuardDiscrepanciesView;
