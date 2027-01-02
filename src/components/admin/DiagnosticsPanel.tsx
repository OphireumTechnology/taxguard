import React, { useCallback, useEffect, useRef, useState } from 'react';
import { latestRequestGate } from '../../hooks/latestRequestGate';
import { diagnosticsMessage, DiagnosticsRequestError, diagnosticsService, type DiagnosticsOverview, type FindingDetail, type FindingRow } from '../../services/diagnosticsService';
import { checkById, DIAGNOSTIC_MODULES, type FindingState } from '../../shared/diagnosticCatalog';
import { DiagnosticFindingView } from './DiagnosticFindingView';
import { DiagnosticsOverviewView, words } from './DiagnosticsOverviewView';

const PAGE = 25;
type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'off' | 'error' };

/** The command center of the diagnostics (proposal 20261226160000). It measures and records; it repairs nothing. */
export function DiagnosticsPanel({ userId }: { userId: string }) {
  const [overview, setOverview] = useState<Load<DiagnosticsOverview>>({ status: 'loading' }), [findings, setFindings] = useState<Load<{ total: number; items: FindingRow[] }>>({ status: 'loading' });
  const [module, setModule] = useState(''), [open, setOpen] = useState('true'), [offset, setOffset] = useState(0);
  const [finding, setFinding] = useState<FindingDetail | null>(null), [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const overviewGate = useRef(latestRequestGate()).current, listGate = useRef(latestRequestGate()).current, detailGate = useRef(latestRequestGate()).current;
  // Kept until the server confirms, so that a repeated click after a lost answer is the same diagnosis.
  const runKey = useRef('');
  const failed = (e: unknown) => ({ status: e instanceof DiagnosticsRequestError && e.status === 503 ? 'off' as const : 'error' as const });

  const loadOverview = useCallback(() => {
    const ticket = overviewGate.begin();
    return diagnosticsService.overview().then(data => { if (overviewGate.isLatest(ticket)) setOverview({ status: 'ready', data }); }, e => { if (overviewGate.isLatest(ticket)) setOverview(failed(e)); });
  }, [overviewGate]);
  const loadFindings = useCallback(() => {
    const ticket = listGate.begin(); setFindings({ status: 'loading' });
    return diagnosticsService.findings({ module, ...(open ? { open: open === 'true' } : {}), limit: PAGE, offset }).then(data => { if (listGate.isLatest(ticket)) setFindings({ status: 'ready', data }); }, e => { if (listGate.isLatest(ticket)) setFindings(failed(e)); });
  }, [listGate, module, open, offset]);
  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => { void loadFindings(); }, [loadFindings]);
  const show = async (id: string) => {
    const ticket = detailGate.begin();
    try { const data = await diagnosticsService.finding(id); if (detailGate.isLatest(ticket)) setFinding(data); } catch (e) { if (detailGate.isLatest(ticket)) setNotice({ error: true, text: diagnosticsMessage(e) }); }
  };
  const run = async () => {
    if (busy) return;
    setBusy(true); setNotice(null); runKey.current ||= crypto.randomUUID();
    try {
      const r = await diagnosticsService.run(runKey.current); runKey.current = '';
      setNotice({ error: false, text: `Diagnosis recorded. New findings: ${r.newFindings}. Opened again: ${r.reopened}.` });
      await Promise.all([loadOverview(), loadFindings(), finding ? show(finding.findingId) : undefined]);
    } catch (e) { setNotice({ error: true, text: diagnosticsMessage(e) }); } finally { setBusy(false); }
  };
  const step = async (to: FindingState, note: string, reference: string) => {
    if (!finding || busy) return;
    setBusy(true); setNotice(null);
    try { const r = await diagnosticsService.move(finding.findingId, { to, version: finding.version, note, ...(reference ? { reference } : {}) }); setNotice({ error: false, text: `Saved. The finding is now: ${words(r.state)}.` }); }
    catch (e) { setNotice({ error: true, text: diagnosticsMessage(e) }); }
    await Promise.all([show(finding.findingId), loadFindings(), loadOverview()]); setBusy(false);
  };

  return <section aria-labelledby="diagnostics-heading" className="space-y-5 text-sm text-slate-300">
    <h1 id="diagnostics-heading" className="text-xl font-bold text-white">Diagnostics</h1>
    <p>Fixed checks of the program, its database and the work of this practice. Only measured results are shown. Repairs are made by people and need the approval of a second administrator.</p>
    {overview.status === 'off' ? <p role="status">Diagnostics are not enabled in this environment. No state is assumed.</p> : <>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void run()} disabled={busy || overview.status !== 'ready'} className="p-2 rounded-lg bg-[#D4A843] text-[#06182B] font-bold disabled:opacity-60">{busy ? 'Working…' : 'Run diagnosis'}</button>
        <button type="button" onClick={() => { void loadOverview(); void loadFindings(); }} disabled={busy} className="p-2 rounded-lg border border-slate-500">Refresh diagnostics</button></div>
      {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {overview.status === 'loading' && <p role="status">Loading diagnostics…</p>}
      {overview.status === 'error' && <p role="alert">Diagnostics could not be loaded. Nothing is shown in their place.</p>}
      {overview.status === 'ready' && <DiagnosticsOverviewView data={overview.data} onModule={m => { setOffset(0); setModule(m); document.getElementById('diag-findings')?.scrollIntoView(); }} />}
      <section aria-labelledby="diag-findings" className="space-y-3"><h2 id="diag-findings" className="text-base font-semibold text-white">Findings</h2>
        <div className="flex flex-wrap gap-3"><label>Module{' '}<select value={module} onChange={e => { setOffset(0); setModule(e.target.value); }} className="text-slate-900"><option value="">All</option>{DIAGNOSTIC_MODULES.map(m => <option key={m.id} value={m.id}>{m.id} {m.name}</option>)}</select></label>
          <label>Show{' '}<select value={open} onChange={e => { setOffset(0); setOpen(e.target.value); }} className="text-slate-900"><option value="true">Open findings</option><option value="false">Closed findings</option><option value="">All findings</option></select></label></div>
        {findings.status === 'loading' && <p role="status">Loading findings…</p>}
        {(findings.status === 'error' || findings.status === 'off') && <p role="alert">Findings could not be loaded. Nothing is shown in their place.</p>}
        {findings.status === 'ready' && (findings.data.items.length === 0 ? <p role="status">No findings are recorded for this selection.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <caption className="text-left py-2">{findings.data.total} recorded finding{findings.data.total === 1 ? '' : 's'}</caption><thead><tr>{['Check', 'Found', 'Severity', 'State', 'Last measurement', 'Details'].map(h => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
          <tbody>{findings.data.items.map(f => <tr key={f.findingId} className="border-t border-slate-700"><td className="p-2">{f.checkId} {checkById.get(f.checkId)?.title}</td><td className="p-2 break-all">{f.subject}</td><td className="p-2">{words(f.severity)}</td><td className="p-2">{words(f.state)}</td>
            <td className="p-2">{f.present ? 'Still there' : 'No longer there'}</td><td className="p-2"><button type="button" onClick={() => void show(f.findingId)} aria-label={`Open finding ${f.checkId} ${f.subject}`} className="underline">Open</button></td></tr>)}</tbody></table></div>)}
        {findings.status === 'ready' && findings.data.total > PAGE && <div className="flex gap-2"><button type="button" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))}>Previous</button>
          <span>{offset + 1}–{Math.min(offset + PAGE, findings.data.total)} of {findings.data.total}</span><button type="button" disabled={offset + PAGE >= findings.data.total} onClick={() => setOffset(o => o + PAGE)}>Next</button></div>}
      </section>
      {finding && <DiagnosticFindingView key={finding.findingId + finding.version} finding={finding} me={userId} busy={busy} onStep={(to, note, reference) => void step(to, note, reference)} onClose={() => { detailGate.begin(); setFinding(null); }} />}
    </>}
  </section>;
}
