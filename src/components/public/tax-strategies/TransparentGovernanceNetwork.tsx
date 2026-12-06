import React from 'react';
import { ShieldCheck, FileSearch, UserCheck, Lock } from 'lucide-react';

export const TransparentGovernanceNetwork: React.FC<{ shouldAnimate?: boolean }> = ({
  shouldAnimate = true,
}) => {
  const stages = [
    {
      icon: FileSearch,
      title: '1. Statutory Eligibility Screening',
      desc: 'Every planning framework maps directly to federal IRC and state revenue authorities.',
    },
    {
      icon: UserCheck,
      title: '2. CPA & Reviewer Verification',
      desc: 'Licensed preparers and senior reviewers evaluate documentation before any election is claimed.',
    },
    {
      icon: Lock,
      title: '3. Audit-Ready Substantiation',
      desc: 'Workpapers, elections, and approval timestamps are preserved in your secure vault.',
    },
  ];

  return (
    <section
      aria-label="Transparent Tax Strategy Governance"
      className={`rounded-2xl bg-[#081C34]/90 border border-slate-700/60 p-6 sm:p-7 space-y-5 ${
        shouldAnimate ? '' : 'destria-motion-paused'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E5B552]">
            Governance Architecture
          </p>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#F8FAFC]">
            Three-Gate Tax Strategy Governance
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/50 border border-emerald-700/40 px-3 py-1.5 rounded-lg">
          <ShieldCheck className="w-4 h-4" />
          Circular 230 Aligned
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {stages.map((stage) => {
          const Icon = stage.icon;
          return (
            <div
              key={stage.title}
              className="rounded-xl bg-[#06182B]/90 border border-slate-700/60 p-4 space-y-2"
            >
              <div className="w-8 h-8 rounded-lg bg-[#0D2745] border border-[#D4A843]/35 flex items-center justify-center text-[#E5B552]">
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold text-[#F8FAFC]">{stage.title}</h3>
              <p className="text-xs text-[#A9B7C8] leading-relaxed">{stage.desc}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
};
