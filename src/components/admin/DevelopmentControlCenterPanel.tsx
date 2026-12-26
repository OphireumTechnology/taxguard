import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Database,
  Cpu,
  Layers,
  Users,
  Server,
  GitCommit,
  FileCheck2,
} from 'lucide-react';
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
  PRODUCTION_ACCEPTANCE_INCOMPLETE: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
  EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE: 'bg-slate-800 text-slate-200 border-slate-500/50',
};

const DIMENSION_STATUS_STYLES: Record<string, string> = {
  VERIFIED: 'bg-emerald-950 text-emerald-300 border-emerald-600/40',
  PARTIAL: 'bg-amber-950 text-amber-300 border-amber-600/40',
  PENDING: 'bg-slate-800 text-slate-300 border-slate-600/40',
  BLOCKED: 'bg-red-950 text-red-300 border-red-600/40',
};

type ControlCenterTab =
  | 'overview'
  | 'gates'
  | 'requirements'
  | 'controls'
  | 'workflows'
  | 'roles'
  | 'agents'
  | 'providers'
  | 'defects';

export const DevelopmentControlCenterPanel: React.FC<DevelopmentControlCenterPanelProps> = ({
  initialData = null,
}) => {
  const [data, setData] = useState<DevelopmentControlCenterSnapshot | null>(initialData);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initialData ? 'ready' : 'loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [section, setSection] = useState<ControlCenterTab>('overview');
  const [requirementStatusFilter, setRequirementStatusFilter] = useState<string>('ALL');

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

  const dimensionList = data ? Object.values(data.dimensions) : [];
  const filteredRequirements = data
    ? data.requirementsCatalog.filter(
        r => requirementStatusFilter === 'ALL' || r.status === requirementStatusFilter,
      )
    : [];

  return (
    <section className="space-y-6" aria-label="Development Control Center">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#D4A843]">
            Administrator Governance &amp; Commissioning Control Center
          </p>
          <h1 className="text-xl font-bold text-white mt-0.5">Development Control Center</h1>
          <p className="text-xs text-slate-400 mt-1">
            All 10 completion and commissioning dimensions are computed dynamically on the server and reported separately without conflation.
          </p>
          {data && (
            <p className="text-[11px] font-mono text-slate-400 mt-1 flex items-center gap-2">
              <GitCommit className="w-3.5 h-3.5 text-[#D4A843]" />
              <span>
                Track: {data.releaseTrack} | Branch: {data.sourceRevision.branch} | Commit:{' '}
                {data.sourceRevision.commitSha.slice(0, 12)}
              </span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          {data && (
            <span
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold ${
                RELEASE_BADGE_STYLES[data.productionReleaseStatus] ??
                'bg-slate-800 text-slate-200 border-slate-600'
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
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-950/40 p-5 text-sm text-red-200 flex items-start gap-3"
        >
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Development Control Center unavailable</p>
            <p className="text-xs text-red-300/90 mt-1">{errorMessage}</p>
          </div>
        </div>
      )}

      {status === 'ready' && data && (
        <>
          {/* 10 Separated Governance & Commissioning Dimensions (MD12-011) */}
          <div className="space-y-2">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-300">
              10 Separated Governance &amp; Commissioning Dimensions
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
              {dimensionList.map(dim => (
                <div
                  key={dim.key}
                  className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-3.5 flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-slate-200">{dim.label}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                        DIMENSION_STATUS_STYLES[dim.status] ?? 'bg-slate-800 text-slate-300 border-slate-600'
                      }`}
                    >
                      {dim.status}
                    </span>
                  </div>
                  <div className="mt-2">
                    <div className="text-xl font-bold text-white">{dim.percentage}%</div>
                    <p className="text-[11px] font-mono text-[#D4A843]">
                      {dim.numerator} / {dim.denominator}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">{dim.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Core Subsystem Summary Cards */}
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
                {data.canonicalImplementation.numerator} / {data.canonicalImplementation.denominator} source files;{' '}
                {data.canonicalImplementation.functionallyImplemented} functionally implemented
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
                {data.enterpriseControls.validatedCount} validated / {data.enterpriseControls.implementedCount} implemented of{' '}
                {data.enterpriseControls.totalControls}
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
                {data.aiWorkforce.specializedHandlersImplemented} / {data.aiWorkforce.authorizedOperationalAgents} local handlers;{' '}
                {data.aiWorkforce.hostedCommissionedAgents} hosted; A39{' '}
                {data.aiWorkforce.a39ReservedFailClosed ? 'RESERVED' : 'UNVERIFIED'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Database &amp; Test Evidence</span>
                <Database className="w-4 h-4 text-slate-300" />
              </div>
              <div className="text-sm font-mono font-bold text-amber-300 mt-2">
                {data.databaseReadiness.schemaState}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {data.testExecution.testsPassed}/{data.testExecution.totalTests} tests (
                {data.testExecution.commitBound ? 'commit-bound' : 'unbound'}); {data.openDefects.p0Blockers} P0 blockers
              </p>
            </div>
          </div>

          {/* Drill-Down Navigation Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-700/60 pb-3">
            {(
              [
                ['overview', 'Infrastructure & Summary'],
                ['gates', `Release Gates (${data.releaseGates.filter(g => g.passed).length}/${data.releaseGates.length})`],
                ['requirements', `230 Requirements (${data.requirementsCatalog.length})`],
                ['controls', `112 Controls (${data.enterpriseControls.totalControls})`],
                ['workflows', '18 Tax Workflows'],
                ['roles', '7 Core Roles'],
                ['agents', `61 AI Agents (${data.aiWorkforce.totalCanonicalAgents})`],
                ['providers', 'External Providers'],
                ['defects', `Defects & Fixes (${data.openDefects.total} open / ${data.master13DefectResolutions.length} resolved)`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={section === key}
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
                  <span>Infrastructure &amp; Evidence Verification</span>
                </h2>
                <dl className="grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-slate-400">Production API</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.railwayProductionUrl}</dd>
                  <dt className="text-slate-400">Railway Synchronized</dt>
                  <dd className="text-slate-200 font-mono">
                    {data.infrastructureReadiness.railwaySynchronized ? 'YES' : 'NO'} (fresh:{' '}
                    {data.infrastructureReadiness.railwayEvidenceFresh ? 'YES' : 'NO'}, commit match:{' '}
                    {data.infrastructureReadiness.railwayCommitMatchesSource ? 'YES' : 'NO'})
                  </dd>
                  <dt className="text-slate-400">Public Website</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.publicWebsiteUrl}</dd>
                  <dt className="text-slate-400">Public Website Verified</dt>
                  <dd className="text-slate-200 font-mono">
                    {data.infrastructureReadiness.publicWebsiteVerified ? 'YES' : 'NO'}
                  </dd>
                  <dt className="text-slate-400">Resend Provider-Confirmed</dt>
                  <dd className="text-slate-200 font-mono">
                    {data.infrastructureReadiness.resendEmailVerified ? 'YES' : 'NO'} (
                    {data.infrastructureReadiness.resendVerificationReason})
                  </dd>
                  <dt className="text-slate-400">Durable Cutover Routers</dt>
                  <dd className="text-slate-200 font-mono">{data.infrastructureReadiness.cutoverRoutersTotal}</dd>
                  <dt className="text-slate-400">Test Evidence Binding</dt>
                  <dd className="text-slate-200 font-mono">
                    {data.testExecution.commitBound
                      ? `BOUND (${(data.testExecution.gitCommitSha || '').slice(0, 10)})`
                      : 'UNBOUND'}
                  </dd>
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

          {section === 'gates' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Gate ID</th>
                    <th scope="col" className="px-4 py-2.5">Mandatory Production Gate</th>
                    <th scope="col" className="px-4 py-2.5">Status</th>
                    <th scope="col" className="px-4 py-2.5">Evidence Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.releaseGates.map(gate => (
                    <tr key={gate.id}>
                      <td className="px-4 py-2 font-mono">{gate.id}</td>
                      <td className="px-4 py-2 font-medium">{gate.label}</td>
                      <td
                        className={`px-4 py-2 font-mono font-semibold ${
                          gate.passed ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {gate.passed ? 'PASSED' : 'BLOCKED'}
                      </td>
                      <td className="px-4 py-2 text-slate-300">{gate.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'requirements' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="dcc-req-filter" className="text-xs text-slate-300">
                  Filter by status:
                </label>
                <select
                  id="dcc-req-filter"
                  value={requirementStatusFilter}
                  onChange={e => setRequirementStatusFilter(e.target.value)}
                  className="rounded-lg bg-[#0D2745] border border-slate-600/60 text-xs text-slate-100 px-2.5 py-1.5"
                >
                  <option value="ALL">ALL ({data.requirementsCatalog.length})</option>
                  {Object.entries(data.canonicalImplementation.byStatus).map(([st, count]) => (
                    <option key={st} value={st}>
                      {st} ({count})
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto max-h-[480px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60 sticky top-0">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">ID</th>
                      <th scope="col" className="px-4 py-2.5">Requirement</th>
                      <th scope="col" className="px-4 py-2.5">Status</th>
                      <th scope="col" className="px-4 py-2.5">Source Files</th>
                      <th scope="col" className="px-4 py-2.5">Tests</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-200">
                    {filteredRequirements.map(row => (
                      <tr key={row.id}>
                        <td className="px-4 py-2 font-mono">{row.id}</td>
                        <td className="px-4 py-2">{row.requirement}</td>
                        <td className="px-4 py-2 font-mono text-amber-300">{row.status}</td>
                        <td className="px-4 py-2 font-mono">{row.hasSourceFiles ? 'YES' : 'NO'}</td>
                        <td className="px-4 py-2 font-mono">{row.testCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'controls' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60 sticky top-0">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Control ID</th>
                    <th scope="col" className="px-4 py-2.5">Enterprise Control</th>
                    <th scope="col" className="px-4 py-2.5">Classification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.enterpriseControls.items.map(row => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-mono">{row.id}</td>
                      <td className="px-4 py-2">{row.requirement}</td>
                      <td className="px-4 py-2 font-mono text-amber-300">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

          {section === 'agents' && (
            <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60 sticky top-0">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Agent</th>
                    <th scope="col" className="px-4 py-2.5">Name</th>
                    <th scope="col" className="px-4 py-2.5">Local</th>
                    <th scope="col" className="px-4 py-2.5">Staging</th>
                    <th scope="col" className="px-4 py-2.5">Production</th>
                    <th scope="col" className="px-4 py-2.5">Website</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-200">
                  {data.aiWorkforce.agents.map(agent => (
                    <tr key={agent.agentId}>
                      <td className="px-4 py-2 font-mono font-semibold text-[#D4A843]">
                        {agent.agentId} {agent.reserved ? '(RESERVED)' : ''}
                      </td>
                      <td className="px-4 py-2">{agent.name}</td>
                      <td className="px-4 py-2 font-mono">{agent.locallyImplemented ? 'YES' : 'NO'}</td>
                      <td className="px-4 py-2 font-mono">{agent.stagingAccepted ? 'YES' : 'NO'}</td>
                      <td className="px-4 py-2 font-mono">{agent.productionCommissioned ? 'YES' : 'NO'}</td>
                      <td className="px-4 py-2 font-mono">{agent.websiteIntegrated ? 'YES' : 'NO'}</td>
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
            <div className="space-y-6">
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Active Open Production &amp; Governance Blockers ({data.openDefects.total})</span>
                </h2>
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

              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-emerald-400" />
                  <span>Master Development 13.0 Resolved Source Defects ({data.master13DefectResolutions.length}/18)</span>
                </h2>
                <div className="rounded-xl border border-slate-700/60 bg-[#0A2038] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#071A2E] text-slate-300 border-b border-slate-700/60">
                      <tr>
                        <th scope="col" className="px-4 py-2.5">Defect ID</th>
                        <th scope="col" className="px-4 py-2.5">Severity</th>
                        <th scope="col" className="px-4 py-2.5">Status</th>
                        <th scope="col" className="px-4 py-2.5">File</th>
                        <th scope="col" className="px-4 py-2.5">Resolution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-200">
                      {data.master13DefectResolutions.map(item => (
                        <tr key={item.id}>
                          <td className="px-4 py-2 font-mono font-bold text-[#D4A843]">{item.id}</td>
                          <td className="px-4 py-2 font-mono">{item.severity}</td>
                          <td className="px-4 py-2 font-mono text-emerald-300">{item.status}</td>
                          <td className="px-4 py-2 font-mono text-slate-300">{item.file}</td>
                          <td className="px-4 py-2 text-slate-300">{item.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
