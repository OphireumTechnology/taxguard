import React from 'react';
import { ShieldCheck, FileSearch, UserCheck, Lock } from 'lucide-react';

export const FinancialTransparencyFlow: React.FC<{ shouldAnimate?: boolean }> = () => {
  const steps = [
    { icon: Lock, title: '1. Encrypted Intake', desc: 'Source documents enter an access-controlled vault.' },
    { icon: FileSearch, title: '2. AI Verification', desc: 'Automated OCR tie-out checks flag missing forms.' },
    { icon: UserCheck, title: '3. CPA Review', desc: 'Practitioner validation ensures statutory accuracy.' },
    { icon: ShieldCheck, title: '4. Client Authorization', desc: 'Explicit e-signature prior to electronic filing.' },
  ];
  return (
    <section className="rounded-3xl bg-[#0C2440]/80 border border-[#1E3A5F] p-7 sm:p-10 space-y-6">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-widest text-[#E5B552]">Traceable Workflow</p>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">End-to-End Financial Transparency</h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.title} className="p-5 rounded-2xl bg-[#071A2E] border border-slate-700/70 space-y-2">
              <Icon className="w-5 h-5 text-[#E5B552]" />
              <h3 className="font-semibold text-sm text-white">{s.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{s.desc}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
};
