import React from 'react';
import { ShieldAlert, ArrowRight } from 'lucide-react';

interface AuditDefenseShowcaseProps {
  onRequestEvaluation: () => void;
  shouldAnimate?: boolean;
}

export const AuditDefenseShowcase: React.FC<AuditDefenseShowcaseProps> = ({
  onRequestEvaluation,
}) => {
  return (
    <section className="rounded-3xl bg-gradient-to-br from-[#0C2440] to-[#06182B] border border-[#D4A843]/40 p-7 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
      <div className="space-y-3 max-w-2xl">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#E5B552]">
          <ShieldAlert className="w-4 h-4" />
          <span>IRS Notice &amp; Audit Representation</span>
        </div>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">
          Structured Response for CP2000, Transcript Reviews &amp; Exam Notices
        </h2>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Received an IRS or state notice? Our team pulls official transcripts, reconciles discrepancies, and prepares substantiated responses.
        </p>
      </div>
      <button
        type="button"
        onClick={onRequestEvaluation}
        className="px-6 py-3.5 rounded-xl font-bold text-xs text-[#071D3A] bg-gradient-to-r from-[#C99A35] to-[#E5B552] hover:brightness-105 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        <span>Request Notice Evaluation</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </section>
  );
};
