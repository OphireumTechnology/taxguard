import React from 'react';
import { ShieldCheck, Clock } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const StaffOnboardingStatusPage: React.FC = () => {
  const { currentUser, logout, setCurrentPage } = useApp();

  return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-slate-100">
      <div className="rounded-2xl bg-[#0A2038] border border-[#D4A843]/40 p-6 sm:p-8 space-y-5 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#071A2E] border border-[#D4A843]/40 flex items-center justify-center text-[#E5B552]">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
              Staff Membership Verification
            </p>
            <h1 className="font-serif text-xl font-bold text-white">
              Staff Onboarding Status
            </h1>
          </div>
        </div>

        <div className="rounded-xl bg-[#071A2E] border border-slate-700/60 p-4 text-xs space-y-2">
          <p className="text-slate-300">
            Account: <span className="font-mono text-white">{currentUser?.email || 'Unknown'}</span>
          </p>
          <p className="text-slate-300">
            Role: <span className="font-mono text-[#E5B552]">{currentUser?.role || 'pending'}</span>
          </p>
          <p className="text-slate-300">
            Status: <span className="font-mono text-amber-300">{currentUser?.status || 'pending_approval'}</span>
          </p>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            Practice staff accounts remain suspended until multi-factor authentication is enrolled and an authorized administrator activates your workspace membership.
          </span>
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => setCurrentPage('staff_account_security')}
            className="px-4 py-2 rounded-xl bg-[#D4A843] text-[#06182B] font-bold text-xs hover:bg-[#E1BB60] transition"
          >
            Security &amp; MFA Setup
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="px-4 py-2 rounded-xl bg-[#071A2E] border border-slate-600 text-slate-200 text-xs hover:border-[#D4A843]/50 transition"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};
