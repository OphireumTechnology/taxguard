import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, CheckCircle2, AlertTriangle, Database, Cpu, Layers, Users, Server } from 'lucide-react';
import { apiEndpoint } from '../../config/apiEndpoint';
import { getStoredToken } from '../../services/api';
import type { DevelopmentControlCenterSnapshot } from '../../server/developmentControlCenter';

export interface DevelopmentControlCenterPanelProps {
  initialData?: DevelopmentControlCenterSnapshot | null;
}

const RELEASE_BADGE_STYLES: Record<string, string> = {
  PRODUCTION_FULLY_ACCEPTED: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
  DATABASE_COMMISSIONING_INCOMPLETE: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
  DEPLOYMENT_SYNCHRONIZATION_PENDING: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
  EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE: 'bg-slate-800 text-slate-200 border-slate-500/50',
};

export const DevelopmentControlCenterPanel: React.FC<DevelopmentControlCenterPanelProps> = ({ initialData = null }) => {
  const [data, setData] = useState<DevelopmentControlCenterSnapshot | null>(initialData);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialData ? 'ready' : 'loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [section, setSection] = useState<'overview' | 'workflows' | 'roles' | 'defects' | 'providers'>('overview');

  const loadSnapshot = useCallback(async (signal?: AbortSignal) => {
    setStatus('loading');
    setErrorMessage(null);
    try {
      const token = getStoredToken();
      const response = await fetch(apiEndpoint('/api/development-control-center'), {
        method: 'GET',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        throw new Error(errPayload?.error || `Request refused with HTTP ${response.status}.`);
      }
      const snapshot = (await response.json()) as DevelopmentControlCenterSnapshot;
      if (!snapshot || typeof snapshot.productionReleaseStatus !== 'string') {
        throw new Error('Invalid control center payload.');
      }
      setData(snapshot);
      setStatus('ready');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setStatus('error');
      setErrorMessage(err?.message || 'Unable to load development control metrics from server.');
    }
  }, []);

  useEffect(() => {
    if (initialData) return;
    const controller = new AbortController();
    void loadSnapshot(controller.signal);
    return () => controller.abort();
  }, [initialData, loadSnapshot]);

  return (
    <section className="space-y-6" aria-label="Development Control Center">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#D4A843]">
            Administrator Governance Telemetry
          </p>
          <h1 className="text-xl font-bold text-white mt-0.5">Development Control Center</h1>
          <p className="text-xs text-slate-400 mt-1">
            All metrics are calculated dynamically on the server from traceability evidence, workforce specs, and live readiness probes.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {data && (
            <span
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold ${
                RELEASE_BADGE_STYLES[data.productionReleaseStatus] ?? 'bg-slate-800 text-slate-200 border-slate-600'
              }`}
            >
              {data.productionReleaseStatus}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0D2745] hover:bg-[#13345B] text-slate-100 text-xs font-medium border border-slate-600/60 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Metrics</span>
          </button>
        </div>
      </div>

      {status === 'loading' && (
        <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-6 text-sm text-slate-300">
          Loading dynamic development control center metrics...
        </div>
      )}

      {status === 'error' && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 p-5 text-sm text-red-200 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Development Control Center unavailable</p>
            <p className="text-xs text-red-300/90 mt-1">{errorMessage}</p>
          </div>
        </div>
      )}

      {status === 'ready' && data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Canonical Implementation</span>
                <Layers className="w-4 h-4 text-[#D4A843]" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.canonicalImplementation.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.canonicalImplementation.numerator} / {data.canonicalImplementation.denominator} requirements with verified source artifacts
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Canonical Validation</span>
                <CheckCircle2 className="w-4 h-4 text-[#D4A843]" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.canonicalValidation.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.canonicalValidation.validatedCount} validated, {data.canonicalValidation.insufficientlyTestedCount} locally tested
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Enterprise Controls</span>
                <ShieldAlert className="w-4 h-4 text-[#D4A843]" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.enterpriseControls.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.enterpriseControls.validatedCount} validated / {data.enterpriseControls.implementedCount} implemented of {data.enterpriseControls.totalControls}
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>AI Workforce (A00-A60)</span>
                <Cpu className="w-4 h-4 text-[#D4A843]" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.aiWorkforce.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.aiWorkforce.specializedHandlersImplemented} / {data.aiWorkforce.authorizedOperationalAgents} operational handlers; A39 {data.aiWorkforce.a39ReservedFailClosed ? 'RESERVED' : 'UNVERIFIED'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Tax Workflow Gates</span>
                <Layers className="w-4 h-4 text-slate-300" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.taxWorkflows.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.taxWorkflows.deterministicGatesValidated} / {data.taxWorkflows.totalStages} deterministic gates validated
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Core Role Environments</span>
                <Users className="w-4 h-4 text-slate-300" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.coreRoles.percentage}%
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.coreRoles.readShellsValidated} / {data.coreRoles.totalCoreRoles} core role shells validated (+{data.coreRoles.illustrativeRolesCount} gated illustrative)
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Database Readiness</span>
                <Database className="w-4 h-4 text-slate-300" />
              </div>
              <div className="text-sm font-mono font-bold text-amber-300 mt-2">
                {data.databaseReadiness.schemaState}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.databaseReadiness.verifiedTablesCount} / {data.databaseReadiness.totalRequiredTables} tables verified (ref {data.databaseReadiness.supabaseProjectRef})
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Test Execution &amp; Open Defects</span>
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-bold text-white mt-2">
                {data.testExecution.recorded ? `${data.testExecution.passPercentage}%` : 'NOT RECORDED'}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.testExecution.testsPassed}/{data.testExecution.totalTests} tests; {data.openDefects.p0Blockers} P0 blockers ({data.openDefects.total} total)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-700/60 pb-3">
            {(
              [
                ['overview', 'Infrastructure & Summary'],
                ['workflows', '18 Tax Workflows'],
                ['roles', '7 Core Roles'],
                ['providers', 'External Providers'],
                ['defects', `Open Defects (${data.openDefects.total})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSection(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  section === key
                    ? 'bg-[#D4A843] text-[#06182B] font-bold'
                    : 'bg-[#0D2745] text-slate-300 hover:bg-[#13345B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {section === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#D4A843]" />
                  <span>Infrastructure Readiness</span>
                </h2>
                <dl className="grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-slate-400">Production API</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.railwayProductionUrl}</dd>
                  <dt className="text-slate-400">Railway Synchronized</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.railwaySynchronized ? 'YES' : 'NO'}</dd>
                  <dt className="text-slate-400">Public Website</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.publicWebsiteUrl}</dd>
                  <dt className="text-slate-400">Public Website Verified</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.publicWebsiteVerified ? 'YES' : 'NO'}</dd>
                  <dt className="text-slate-400">Resend Delivery Verified</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.resendEmailVerified ? 'YES' : 'NO'}</dd>
                  <dt className="text-slate-400">Durable Cutover Routers</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.cutoverRoutersTotal}</dd>
                </dl>
              </div>

              <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white">Canonical Status Distribution</h2>
                <dl className="space-y-1.5 text-xs">
                  {Object.entries(data.canonicalImplementation.byStatus).map(([label, count]) => (
                    <div key={label} className="flex items-center justify-between border-b border-slate-800 pb-1">
                      <dt className="text-slate-300">{label}</dt>
                      <dd className="font-mono text-[#D4A843] font-semibold">{count}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-[11px] text-slate-400">
                  Generated: <time dateTime={data.generatedAt}>{data.generatedAt}</time>
                </p>
              </div>
            </div>
          )}

          {section === 'workflows' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Stage</th>
                    <th scope="col" className="px-4 py-2.5">Workflow Name</th>
                    <th scope="col" className="px-4 py-2.5">Deterministic Gate</th>
                    <th scope="col" className="px-4 py-2.5">Complete Product Experience</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.taxWorkflows.stages.map(row => (
                    <tr key={row.stage}>
                      <td className="px-4 py-2 font-mono">Stage {String(row.stage).padStart(2, '0')}</td>
                      <td className="px-4 py-2 font-medium">{row.name}</td>
                      <td className="px-4 py-2 font-mono text-emerald-300">{row.gateStatus}</td>
                      <td className="px-4 py-2 font-mono text-amber-300">{row.productStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'roles' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Core Role</th>
                    <th scope="col" className="px-4 py-2.5">Bounded Read Shell</th>
                    <th scope="col" className="px-4 py-2.5">Full Role Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.coreRoles.roles.map(row => (
                    <tr key={row.role}>
                      <td className="px-4 py-2 font-mono font-semibold">{row.role}</td>
                      <td className="px-4 py-2 font-mono text-emerald-300">{row.readStatus}</td>
                      <td className="px-4 py-2 font-mono text-amber-300">{row.fullStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'providers' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Provider</th>
                    <th scope="col" className="px-4 py-2.5">Reported Status</th>
                    <th scope="col" className="px-4 py-2.5">Operational</th>
                    <th scope="col" className="px-4 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.externalProviderReadiness.map(row => (
                    <tr key={row.provider}>
                      <td className="px-4 py-2 font-mono font-semibold">{row.provider}</td>
                      <td className="px-4 py-2 font-mono">{row.status}</td>
                      <td className="px-4 py-2 font-mono">{row.isOperational ? 'YES' : 'NO'}</td>
                      <td className="px-4 py-2 text-slate-300">{row.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'defects' && (
            <div className="space-y-3">
              {data.openDefects.items.map(item => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4 flex items-start justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#D4A843]">{item.id}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-200">
                        {item.category}
                      </span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-300">
                        {item.severity}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5">{item.summary}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {item.releaseBlocking ? 'RELEASE_BLOCKING' : 'TRACKED'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
};
