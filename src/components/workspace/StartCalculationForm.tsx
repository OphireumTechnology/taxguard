import React, { useEffect, useState } from 'react';
import { taxEngineMessage, taxEngineService, type CaseEvidence, type RuleSetSummary } from '../../services/taxEngineService';

type Fact = { factPath: string; unit: string; required: boolean };
type RuleSetFacts = { inputs?: Fact[]; parameters?: Array<{ filingStatus?: string }> };
const AMOUNT = /^-?\d{1,13}(\.\d{1,2})?$/, REFERENCE = /^[A-Za-z0-9_.:-]{3,128}$/;
const references = (text: string) => text.split(/[\s,]+/).filter(Boolean);

/**
 * Starts a calculation for the selected case. The preparer enters the facts that the approved rule set asks for and
 * the evidence for each one; the server calculates, checks the evidence and the permission, and records the run for an
 * independent review. The browser calculates nothing.
 */
export function StartCalculationForm({ caseId, taxYear, onRecorded }: { caseId: string; taxYear: number; onRecorded: () => void }) {
  const [ruleSets, setRuleSets] = useState<{ status: 'loading' | 'ready' | 'error'; items: RuleSetSummary[]; message?: string }>({ status: 'loading', items: [] });
  const [ruleSetId, setRuleSetId] = useState('');
  const [facts, setFacts] = useState<RuleSetFacts | null>(null);
  const [filingStatus, setFilingStatus] = useState('');
  const [values, setValues] = useState<Record<string, { value: string; evidence: string }>>({});
  const [offered, setOffered] = useState<{ items: CaseEvidence[]; message?: string }>({ items: [] });
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    taxEngineService.ruleSets(taxYear).then(items => { if (current) setRuleSets({ status: 'ready', items: items.filter(r => r.status === 'APPROVED') }); })
      .catch(e => { if (current) setRuleSets({ status: 'error', items: [], message: taxEngineMessage(e) }); });
    return () => { current = false; };
  }, [taxYear]);
  useEffect(() => {
    let current = true;
    taxEngineService.caseEvidence(caseId).then(items => { if (current) setOffered({ items }); }).catch(e => { if (current) setOffered({ items: [], message: taxEngineMessage(e) }); });
    return () => { current = false; };
  }, [caseId]);
  useEffect(() => {
    let current = true;
    setFacts(null); setFilingStatus(''); setValues({}); setNotice(null);
    if (ruleSetId) taxEngineService.ruleSet(ruleSetId).then(r => { if (current) setFacts(r.definition as RuleSetFacts); })
      .catch(e => { if (current) setNotice({ error: true, text: taxEngineMessage(e) }); });
    return () => { current = false; };
  }, [ruleSetId]);

  const inputs = facts?.inputs ?? [];
  const statuses = [...new Set((facts?.parameters ?? []).flatMap(p => p.filingStatus ? [p.filingStatus] : []))].sort();
  const entered = inputs.map(i => ({ ...i, value: (values[i.factPath]?.value ?? '').trim(), evidence: references(values[i.factPath]?.evidence ?? '') }));
  const complete = entered.length > 0 && entered.some(e => e.value) && entered.every(e => e.value
    ? AMOUNT.test(e.value) && e.evidence.length > 0 && e.evidence.every(r => REFERENCE.test(r)) : !e.required && e.evidence.length === 0);
  const change = (factPath: string, part: 'value' | 'evidence', text: string) =>
    setValues(v => ({ ...v, [factPath]: { value: '', evidence: '', ...v[factPath], [part]: text } }));
  // An accepted value brings its amount and its proof; a reviewed document brings only the proof.
  const take = (factPath: string, ref: string) => {
    const e = offered.items.find(x => x.ref === ref); if (!e) return;
    setValues(v => ({ ...v, [factPath]: { value: e.value ?? v[factPath]?.value ?? '', evidence: e.ref } }));
  };
  const start = async () => {
    if (busy || !complete) return;
    setBusy(true); setNotice(null);
    try {
      const run = await taxEngineService.startRun(caseId, { ruleSetId, ...(filingStatus ? { filingStatus } : {}),
        inputs: entered.filter(e => e.value).map(e => ({ factPath: e.factPath, value: e.value, evidenceIds: e.evidence })) });
      setNotice({ error: false, text: run.replayed ? 'The same calculation is already recorded for this case, so nothing new was stored.'
        : 'Calculation recorded. The independent reviewer of this case decides on it.' }); setValues({}); onRecorded();
    } catch (e) { setNotice({ error: true, text: taxEngineMessage(e) }); }
    finally { setBusy(false); }
  };

  return <form aria-label="Start a calculation" className="tg-manager-controls" onSubmit={e => { e.preventDefault(); void start(); }}>
    <h5>Start a calculation</h5>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {ruleSets.status === 'loading' && <p role="status">Loading approved rule sets…</p>}
    {ruleSets.status === 'error' && <p role="alert">{ruleSets.message}</p>}
    {ruleSets.status === 'ready' && ruleSets.items.length === 0 && <p role="status">No approved rule set exists for {taxYear}. A calculation needs one.</p>}
    {ruleSets.items.length > 0 && <label>Rule set<select required value={ruleSetId} onChange={e => setRuleSetId(e.target.value)}><option value="">Select</option>
      {ruleSets.items.map(r => <option key={r.ruleSetId} value={r.ruleSetId}>{r.returnFamily} · {r.jurisdictionCode} · {r.taxYear} · version {r.version}{r.synthetic ? ' (synthetic)' : ''}</option>)}</select></label>}
    {offered.message && <p role="status">The accepted values of this case could not be loaded ({offered.message}). They can still be entered.</p>}
    {statuses.length > 0 && <label>Filing status in the rule set<select value={filingStatus} onChange={e => setFilingStatus(e.target.value)}><option value="">General rule</option>
      {statuses.map(s => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}</select></label>}
    {inputs.map(i => <fieldset key={i.factPath}><legend>{i.factPath} ({i.unit}{i.required ? ', required' : ', optional'})</legend>
      {offered.items.length > 0 && <label>Take from the case<select value={offered.items.some(e => e.ref === values[i.factPath]?.evidence) ? values[i.factPath]?.evidence : ''} onChange={e => take(i.factPath, e.target.value)}><option value="">Select, or enter it below</option>
        {offered.items.filter(e => e.kind === 'DOCUMENT' || AMOUNT.test(e.value ?? '')).map(e => <option key={e.ref} value={e.ref}>{e.kind === 'EXTRACTION' ? `${e.fieldKey}: ${e.value} (accepted, ${e.fileName ?? e.documentId})` : `${e.fileName ?? e.documentId} (reviewed document)`}</option>)}</select></label>}
      <label>Value<input inputMode="decimal" required={i.required} value={values[i.factPath]?.value ?? ''} onChange={e => change(i.factPath, 'value', e.target.value)} /></label>
      <label>Evidence, such as document:identifier (more than one: separate with commas)<input required={i.required} value={values[i.factPath]?.evidence ?? ''} onChange={e => change(i.factPath, 'evidence', e.target.value)} /></label>
    </fieldset>)}
    {inputs.length > 0 && <button type="submit" disabled={busy || !complete}>{busy ? 'Calculating…' : 'Calculate and record'}</button>}
  </form>;
}
