import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

type ArchiveAdvisory=Pick<ClientWorkforceAdvisory,'scope'|'structured_data'>;
const object=(v:unknown):Record<string,unknown>|null=>v!==null && typeof v==='object' && !Array.isArray(v)?v as Record<string,unknown>:null;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function scopedSnapshot(a:ArchiveAdvisory) {
  const s=object(a.structured_data.recorded_archive_snapshot);
  return s && s.tenant_id===a.scope.tenant_id && s.client_id===a.scope.client_id &&
    s.tax_case_id===a.scope.tax_case_id && s.tax_year===a.scope.tax_year ? s:null;
}
/** Legacy or malformed results cannot offer a recorded-integrity acknowledgement. */
export function canAcknowledgeArchiveEvidence(a:ArchiveAdvisory):boolean {
  const s=scopedSnapshot(a),seal=object(s?.seal),data=a.structured_data;
  return Boolean(s && seal && s.canonical_check_matches===true && data.recorded_acknowledgement_allowed===true &&
    data.acknowledgement_scope==='RECORDED_CASE_FILE_ONLY' && data.archive_authorized===false &&
    Array.isArray(data.recorded_archive_blockers) && data.recorded_archive_blockers.length===0 &&
    typeof seal.seal_id==='string' && count(seal.seal_no) && seal.seal_no>0 &&
    digest(s.case_facts_sha256) && digest(seal.recorded_sha256) && seal.recorded_sha256===seal.recomputed_sha256 && seal.recorded_sha256===s.live_sha256 &&
    count(seal.item_count) && seal.item_count>0 && seal.item_count===seal.actual_item_count && seal.item_count===s.live_item_count &&
    s.invalid_live_items===0 && s.open_points===0 && count(s.current_workpapers) && s.current_workpapers>0 &&
    s.unapproved_workpapers===0 && s.stale_workpapers===0 && count(s.current_returns) && s.current_returns>0 &&
    s.current_returns===s.approved_returns);
}
export function A49ArchiveEvidenceView({advisory}:{advisory:ArchiveAdvisory}) {
  const s=scopedSnapshot(advisory),seal=object(s?.seal),data=advisory.structured_data;
  const blockers=Array.isArray(data.recorded_archive_blockers)?data.recorded_archive_blockers.filter((v):v is string=>typeof v==='string'):[];
  const amount=(v:unknown)=>count(v)?String(v):'Unavailable';
  return <section aria-label="Recorded case-file review" className="space-y-2 rounded border border-slate-700 p-3 text-sm">
    <p className="font-semibold">Recorded case-file review</p>
    <p>Independent acknowledgement is limited to the recorded seal and case metadata. Signed artifacts, retention policy, audit sealing and archive authorization still require separate human verification.</p>
    {!s?<p>Recorded evidence unavailable.</p>:<dl className="grid grid-cols-2 gap-2">
      <dt>Latest seal</dt><dd>{seal?amount(seal.seal_no):'Missing'}</dd>
      <dt>Sealed items</dt><dd>{amount(seal?.item_count)}</dd>
      <dt>Current file items</dt><dd>{amount(s.live_item_count)}</dd>
      <dt>Unresolved points</dt><dd>{amount(s.open_points)}</dd>
      <dt>Unapproved workpapers</dt><dd>{amount(s.unapproved_workpapers)}</dd>
      <dt>Stale workpapers</dt><dd>{amount(s.stale_workpapers)}</dd>
      <dt>Approved / current returns</dt><dd>{amount(s.approved_returns)} / {amount(s.current_returns)}</dd>
    </dl>}
    {blockers.length>0&&<ul className="list-disc pl-5">{blockers.map((b,i)=><li key={i}>{b.replaceAll('_',' ')}</li>)}</ul>}
    {!canAcknowledgeArchiveEvidence(advisory)&&<p>Return for correction; recorded-case acknowledgement is unavailable.</p>}
  </section>;
}
