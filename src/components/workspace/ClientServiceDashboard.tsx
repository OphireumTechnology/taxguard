import React, { useCallback, useEffect, useState } from 'react';
import { Headset, UserCheck, FileWarning } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getStoredToken } from '../../services/api';
import { PracticeOperationsPanel } from './PracticeOperationsPanel';

export const ClientServiceDashboard: React.FC = () => {
  const { currentUser } = useApp();
  const [onboardingQueue, setOnboardingQueue] = useState<any[]>([]);
  const [missingDocs, setMissingDocs] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadTriage = useCallback(async () => {
    const token = getStoredToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    try {
      const [onbRes, missRes] = await Promise.all([
        fetch('/api/onboarding/queue', { headers }),
        fetch('/api/document-requests/missing', { headers }),
      ]);
      if (onbRes.ok) setOnboardingQueue((await onbRes.json()).items || []);
      if (missRes.ok) setMissingDocs((await missRes.json()).items || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadTriage();
  }, [loadTriage]);

  const decideOnboarding = async (clientId: string, decision: 'approve' | 'request_changes') => {
    const token = getStoredToken();
    const res = await fetch(`/api/onboarding/clients/${encodeURIComponent(clientId)}/decide`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        decision,
        clientReason: decision === 'approve' ? 'Identity & IRC 7216 verified.' : 'Please update mailing address.',
      }),
    });
    if (res.ok) {
      setMsg(`Onboarding ${decision} recorded for ${clientId}.`);
      await loadTriage();
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <header className="border-b border-slate-700/60 pb-4">
        <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
          Destria Tax Services · Client Operations
        </p>
        <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
          <Headset className="w-6 h-6 text-[#D4A843]" />
          Client Service &amp; Operations Dashboard
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Signed in as {currentUser?.name || 'Operations Specialist'} ({currentUser?.role || 'operations'})
        </p>
      </header>

      {msg && <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-400" />
            Client Onboarding Verification Queue ({onboardingQueue.length})
          </h2>
          {onboardingQueue.length === 0 ? (
            <p className="text-slate-400">No onboarding dossiers awaiting verification.</p>
          ) : (
            <div className="space-y-2">
              {onboardingQueue.map((item) => (
                <div key={item.clientId} className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{item.legalName}</div>
                    <div className="text-[11px] font-mono text-slate-400">{item.clientId} · {item.status}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => void decideOnboarding(item.clientId, 'approve')} className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold">
                      Approve
                    </button>
                    <button type="button" onClick={() => void decideOnboarding(item.clientId, 'request_changes')} className="px-2.5 py-1 rounded bg-amber-700 hover:bg-amber-600 text-white">
                      Return
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FileWarning className="w-4 h-4 text-amber-400" />
            Missing Client Document Requests ({missingDocs.length})
          </h2>
          {missingDocs.length === 0 ? (
            <p className="text-slate-400">All client document checklists are fulfilled.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {missingDocs.map((req) => (
                <div key={req.requestId} className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 flex justify-between">
                  <span>{req.clientName} — {req.title}</span>
                  <span className="font-mono text-[#E5B552]">{req.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <PracticeOperationsPanel title="Client Onboarding &amp; Request Triage" />
    </div>
  );
};
