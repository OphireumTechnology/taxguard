import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, FolderCheck, RefreshCw, ArrowRightCircle, PauseCircle, PlayCircle } from 'lucide-react';
import { getStoredToken } from '../../services/api';

export const ENTITY_LABELS: Record<string, string> = {
  client: 'Client',
  case: 'Tax Case',
  task: 'Workflow Task',
  document_request: 'Document Request',
};

export interface PracticeOperationsPanelProps {
  title?: string;
}

interface QueueCase {
  caseId: string;
  clientId: string;
  clientName: string;
  engagementId: string;
  taxYear: number;
  activeStage: number;
  caseStatus: string;
  preparerUid: string | null;
  reviewerUid: string | null;
  rowVersion: number;
  updatedAt: string;
}

export const PracticeOperationsPanel: React.FC<PracticeOperationsPanelProps> = ({
  title = 'Practice Operations Control Queue',
}) => {
  const [cases, setCases] = useState<QueueCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch('/api/practice/operations-queue', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Unable to load practice queue.');
      setCases(Array.isArray(data.items) ? data.items : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach practice operations queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleTransition = async (item: QueueCase, action: 'advance' | 'hold' | 'resume') => {
    setError(null);
    setActionMsg(null);
    try {
      const token = getStoredToken();
      const targetStage = action === 'advance' ? Math.min(18, item.activeStage + 1) : item.activeStage;
      const res = await fetch('/api/live-workflow/transition', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          clientId: item.clientId,
          taxYear: item.taxYear,
          targetStage,
          action,
          rowVersion: item.rowVersion,
          reason: `Staff console ${action} action`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Workflow transition denied.');
      setActionMsg(`Case ${item.caseId} updated to Stage ${data.activeStage} (${data.caseStatus}).`);
      await loadQueue();
    } catch (err: any) {
      setError(err?.message || 'Unable to update stage.');
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-700/60 bg-[#0A2038] p-5 text-slate-200">
      <div className="flex items-center justify-between border-b border-slate-700/50 pb-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Briefcase className="w-5 h-5 text-[#D4A843]" />
          {title}
        </h2>
        <button
          type="button"
          onClick={() => void loadQueue()}
          className="text-xs font-mono text-[#E5B552] hover:text-white inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#071A2E] border border-slate-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Durable PostgreSQL Queue</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {actionMsg && (
        <div role="status" className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 p-3 text-xs text-emerald-200">
          {actionMsg}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-400">Loading active tax engagements...</p>
      ) : cases.length === 0 ? (
        <div className="rounded-lg bg-[#071A2E] border border-slate-700/60 p-4 text-xs text-slate-400 flex items-center gap-2">
          <FolderCheck className="w-4 h-4 text-emerald-400" />
          <span>No active cases found in this tenant scope.</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-700/60 text-slate-400 font-mono text-[11px]">
                <th className="py-2 pr-3">Client</th>
                <th className="py-2 pr-3">Tax Year</th>
                <th className="py-2 pr-3">Stage</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Version</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {cases.map((item) => (
                <tr key={item.caseId} className="hover:bg-[#071A2E]/60">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-white">{item.clientName}</div>
                    <div className="text-[11px] font-mono text-slate-400">{item.clientId} · {item.caseId}</div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono">{item.taxYear}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded bg-[#071A2E] border border-slate-700 font-mono text-[#E5B552]">
                      Stage {String(item.activeStage).padStart(2, '0')} / 18
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono">{item.caseStatus}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">v{item.rowVersion}</td>
                  <td className="py-2.5 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => void handleTransition(item, 'advance')}
                      disabled={item.activeStage >= 18}
                      className="px-2.5 py-1 rounded bg-[#D4A843] hover:bg-[#E5B552] text-[#06182B] font-bold inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" />
                      <span>Advance</span>
                    </button>
                    {item.caseStatus === 'ON_HOLD' ? (
                      <button
                        type="button"
                        onClick={() => void handleTransition(item, 'resume')}
                        className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Resume</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleTransition(item, 'hold')}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Hold</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
