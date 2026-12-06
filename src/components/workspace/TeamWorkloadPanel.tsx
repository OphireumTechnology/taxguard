import React, { useCallback, useEffect, useState } from 'react';
import { Users, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { getStoredToken } from '../../services/api';

export interface TeamWorkloadPanelProps {
  unavailableText?: string;
}

export const TeamWorkloadPanel: React.FC<TeamWorkloadPanelProps> = () => {
  const [staff, setStaff] = useState<Array<{ id: string; name: string; email: string; role: string; assignedCases: number }>>([]);
  const [escalations, setEscalations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadWorkload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch('/api/practice/team-workload', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to load team workload.');
      setStaff(Array.isArray(data.staff) ? data.staff : []);
      setEscalations(Array.isArray(data.escalations) ? data.escalations : []);
    } catch (err: any) {
      setError(err?.message || 'Team workload connection unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkload();
  }, [loadWorkload]);

  const handleResolveMonitoring = async (itemId: string) => {
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/monitoring/items/${encodeURIComponent(itemId)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ resolutionNotes: 'Reviewed and cleared by practice leadership.' }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error || 'Unable to resolve monitoring item.');
      }
      setStatusMsg(`Resolved escalation item ${itemId}.`);
      await loadWorkload();
    } catch (err: any) {
      setError(err?.message || 'Resolution failed.');
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-700/60 bg-[#0A2038] p-5 text-slate-200">
      <div className="flex items-center justify-between border-b border-slate-700/50 pb-3">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#D4A843]" />
          <h2 className="text-base font-bold text-white">Team Workload &amp; SLA Escalations</h2>
        </div>
        <button
          type="button"
          onClick={() => void loadWorkload()}
          className="text-xs font-mono text-[#E5B552] hover:text-white inline-flex items-center gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      {statusMsg && <p role="status" className="text-xs text-emerald-300">{statusMsg}</p>}

      {!loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <h3 className="font-semibold text-white">Staff Directory &amp; Caseload</h3>
            <div className="space-y-2">
              {staff.map((m) => (
                <div key={m.id} className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-white">{m.name}</div>
                    <div className="text-[11px] font-mono text-slate-400">{m.email} · {m.role}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-[#0A2038] border border-slate-700 font-mono text-[#E5B552]">
                    {m.assignedCases} Cases
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-white">Post-Filing Monitoring &amp; Statutory Escalations</h3>
            {escalations.length === 0 ? (
              <div className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 text-slate-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>No open notices or statutory SLA breaches.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {escalations.map((esc) => (
                  <div key={esc.itemId} className="p-3 rounded-lg bg-[#071A2E] border border-slate-700/60 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-white flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>{esc.title}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {esc.clientId} · Due {esc.dueDate || 'N/A'} · SLA L{esc.escalationLevel} · {esc.status}
                      </div>
                    </div>
                    {esc.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        onClick={() => void handleResolveMonitoring(esc.itemId)}
                        className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-semibold shrink-0"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
