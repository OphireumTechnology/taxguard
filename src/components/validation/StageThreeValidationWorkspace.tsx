import React from 'react';
import { ShieldCheck, CheckCircle2, ArrowLeft, FileCheck2 } from 'lucide-react';

export interface StageThreeValidationWorkspaceProps {
  clientId: string;
  selectedTaxYear: number;
  onTaxYearChange?: (year: number) => void;
  userRole?: 'client' | 'staff' | string;
  onOpenAssistant?: () => void;
  onNavigateToStageTwo?: () => void;
}

export const StageThreeValidationWorkspace: React.FC<StageThreeValidationWorkspaceProps> = ({
  clientId,
  selectedTaxYear,
  onNavigateToStageTwo,
}) => {
  return (
    <div className="bg-[#0D2745] text-white border border-slate-700/60 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-5">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A843]/20 text-[#D4A843] border border-[#D4A843]/40">
            STAGE 03 — VALIDATE
          </span>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#D4A843]" />
            Document Cross-Check &amp; Substantiation Gate
          </h2>
          <p className="text-xs text-slate-300">
            Client <span className="font-mono text-[#E5B552]">{clientId}</span> · Tax Year{' '}
            <span className="font-mono text-white">{selectedTaxYear}</span>
          </p>
        </div>
        {onNavigateToStageTwo && (
          <button
            type="button"
            onClick={onNavigateToStageTwo}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#071A2E] border border-slate-600 text-xs font-semibold text-slate-200 hover:border-[#D4A843]/50 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to Stage 02 Collection
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-xl bg-[#071A2E] border border-slate-700/60 p-4 space-y-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <p className="font-semibold text-white">Completeness Verification</p>
          <p className="text-slate-400">
            Cross-checks uploaded source forms against personalized questionnaire obligations.
          </p>
        </div>
        <div className="rounded-xl bg-[#071A2E] border border-slate-700/60 p-4 space-y-2">
          <FileCheck2 className="w-5 h-5 text-[#E5B552]" />
          <p className="font-semibold text-white">TIN &amp; Employer Tie-Out</p>
          <p className="text-slate-400">
            Validates payer identifiers, tax year headers, and federal/state withholding totals.
          </p>
        </div>
        <div className="rounded-xl bg-[#071A2E] border border-slate-700/60 p-4 space-y-2">
          <ShieldCheck className="w-5 h-5 text-sky-400" />
          <p className="font-semibold text-white">Human Reviewer Gate</p>
          <p className="text-slate-400">
            Stages 04–18 remain protected under CPA and Senior Reviewer authority sign-off.
          </p>
        </div>
      </div>
    </div>
  );
};
