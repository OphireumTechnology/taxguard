import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

type Advisory = Pick<ClientWorkforceAdvisory, 'agent_id' | 'structured_data' | 'evidence_pins' |
  'human_review_required' | 'authoritative_mutation' | 'external_submission_allowed'>;
type Pin = ClientWorkforceAdvisory['evidence_pins'][number];
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const BLOCKERS: Record<string, string> = {
  ORIGINAL_FILING_EVIDENCE_REQUIRED: 'Original filing evidence and version required',
  CHANGED_ITEMS_REQUIRED: 'At least one changed return item required',
  APPROVED_PROCEDURE_EVIDENCE_REQUIRED: 'Applicable approved procedure evidence required',
};

function readAmendment(advisory: Advisory) {
  const d = advisory.structured_data;
  if (advisory.agent_id !== 'A42' || advisory.human_review_required !== true ||
      advisory.authoritative_mutation !== false || advisory.external_submission_allowed !== false ||
      !d || d.amendment_schema !== 'A42-v2' || d.amendment_authorized !== false || d.amendment_filed !== false ||
      d.procedure_approved !== false || d.exact_amounts_verified !== false || typeof d.amendment_reason !== 'string' ||
      !integer(d.original_tax_cents) || !integer(d.corrected_tax_cents) || !integer(d.net_change_cents) ||
      d.original_tax_cents < 0 || d.corrected_tax_cents < 0 ||
      d.corrected_tax_cents - d.original_tax_cents !== d.net_change_cents ||
      !Array.isArray(d.changes) || !Array.isArray(d.change_evidence) || d.changes.length > 100 ||
      d.changes.length !== d.change_evidence.length || !Array.isArray(d.approval_blockers) ||
      !d.approval_blockers.every(code => typeof code === 'string' && Object.prototype.hasOwnProperty.call(BLOCKERS, code)) ||
      !Array.isArray(advisory.evidence_pins) || !Array.isArray(d.filing_evidence_states)) return null;
  const states = new Map<string, string>();
  for (const row of d.filing_evidence_states) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' || states.has(row[0]) ||
        (row[1] !== 'VERIFIED' && row[1] !== 'RELEASED')) return null;
    states.set(row[0], row[1]);
  }
  if (states.size !== advisory.evidence_pins.length || advisory.evidence_pins.some(p => !p || !states.has(p.source_id))) return null;
  function pin(v: unknown): Pin | null {
    if (!object(v)) return null;
    const matches = advisory.evidence_pins.filter(p => p && p.source_id === v.source_id);
    const match = matches[0];
    return matches.length === 1 && states.get(match.source_id) === 'VERIFIED' && match.document_record_id === v.document_record_id &&
      match.document_version === v.document_version && match.source_hash === v.source_hash &&
      typeof match.source_id === 'string' && typeof match.document_record_id === 'string' &&
      integer(match.document_version) && match.document_version > 0 &&
      /^[a-f0-9]{64}$/.test(match.source_hash) ? match : null;
  }
  const original = pin(d.original_filing_pin);
  const procedure = pin(d.procedure_pin);
  if (d.original_version_matched !== !!original || (d.original_filing_pin !== null && !original) || (d.procedure_pin !== null && !procedure) ||
      (original && (d.original_filing_source_id !== original.source_id || d.filing !== original.document_version)) ||
      (procedure && (typeof d.procedure !== 'string' || d.procedure_source_id !== procedure.source_id ||
        d.procedure_document_version !== procedure.document_version))) return null;
  const lines = new Set<string>();
  const rows = [];
  for (const raw of d.changes) {
    if (!object(raw) || typeof raw.line !== 'string' || lines.has(raw.line) || !integer(raw.before) ||
        !integer(raw.after) || !integer(raw.delta) || raw.after === raw.before || raw.after - raw.before !== raw.delta) return null;
    const matches = d.change_evidence.filter(row => object(row) && row.line === raw.line);
    const linked = matches.length === 1 && object(matches[0]) ? pin(matches[0].pin) : null;
    if (!linked || linked.source_id !== raw.source || linked.document_version !== raw.version) return null;
    lines.add(raw.line);
    rows.push({ line: raw.line, before: raw.before, after: raw.after, delta: raw.delta, pin: linked });
  }
  const inputDocs = new Map<string, { role: string; source: string }>();
  const rawHashes = new Map<string, { role: string; source: string }>();
  for (const [role, linked] of [['original', original], ['procedure', procedure],
    ...rows.map(row => ['change', row.pin] as const)] as const) {
    if (!linked) continue;
    for (const prior of [inputDocs.get(linked.document_record_id.toLowerCase()), rawHashes.get(linked.source_hash)]) {
      if (prior && (prior.role !== role || prior.source !== linked.source_id)) return null;
    }
    inputDocs.set(linked.document_record_id.toLowerCase(), { role, source: linked.source_id });
    rawHashes.set(linked.source_hash, { role, source: linked.source_id });
  }
  const blockers = d.approval_blockers as string[];
  const expected = [!original && 'ORIGINAL_FILING_EVIDENCE_REQUIRED', !rows.length && 'CHANGED_ITEMS_REQUIRED',
    !procedure && 'APPROVED_PROCEDURE_EVIDENCE_REQUIRED'].filter(Boolean);
  if (JSON.stringify(blockers) !== JSON.stringify(expected) ||
      d.amendment_review_ready !== (blockers.length === 0)) return null;
  return { original, procedure, rows, blockers, ready: blockers.length === 0, reason: d.amendment_reason, procedureId: typeof d.procedure === 'string' ? d.procedure : null,
    originalTax: d.original_tax_cents, correctedTax: d.corrected_tax_cents, delta: d.net_change_cents };
}

export function canApproveAmendment(advisory: Advisory): boolean {
  return readAmendment(advisory)?.ready === true;
}

const label = (pin: Pin | null) => pin ? `${pin.source_id} (version ${pin.document_version})` : 'Not linked';
export function AmendmentEvidenceReview({ advisory }: { advisory: Advisory }) {
  const result = readAmendment(advisory);
  if (!result) return <p role="status" className="text-amber-300">Amendment evidence is incomplete or from an older advisory. Run A42 again before approving a proposal.</p>;
  return <section className="space-y-2" aria-label="Amendment evidence comparison">
    <p>Workflow proposal only. The CPA/EA must verify the actual filed return, procedure and amounts. No amendment is authorized or filed.</p>
    <dl className="grid gap-1">
      <div><dt>Reason</dt><dd>{result.reason}</dd></div>
      <div><dt>Original tax / corrected tax / difference (cents)</dt><dd>{result.originalTax} / {result.correctedTax} / {result.delta}</dd></div>
      <div><dt>Original filing evidence</dt><dd className="break-all">{label(result.original)}</dd></div>
      <div><dt>Procedure / evidence</dt><dd className="break-all">{result.procedureId ?? 'Not named'} · {label(result.procedure)}</dd></div>
    </dl>
    {!!result.blockers.length && <ul className="text-amber-300" aria-label="Amendment prerequisites">{result.blockers.map(code => <li key={code}>{BLOCKERS[code]}</li>)}</ul>}
    {result.rows.length > 0 && <div className="overflow-auto" tabIndex={0} role="region" aria-label="Changed return items">
      <table className="w-full text-left">
        <caption>Changed items (cents)</caption>
        <thead><tr><th scope="col">Line</th><th scope="col">Original</th><th scope="col">Corrected</th><th scope="col">Difference</th><th scope="col">Evidence</th></tr></thead>
        <tbody>{result.rows.map(row => <tr key={row.line}><th scope="row">{row.line}</th><td>{row.before}</td><td>{row.after}</td><td>{row.delta}</td><td className="break-all">{label(row.pin)}</td></tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
