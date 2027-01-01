import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';
import { A43_BLOCKERS, readA43Communication } from '../../shared/a43Communication';

function read(advisory: ClientWorkforceAdvisory) {
  if (advisory.agent_id !== 'A43' || advisory.human_review_required !== true ||
      advisory.authoritative_mutation !== false || advisory.external_submission_allowed !== false) return null;
  return readA43Communication(advisory.structured_data, advisory.scope.tax_year, advisory.workflow_stage);
}
export function canApproveCommunication(advisory: ClientWorkforceAdvisory) {
  return read(advisory)?.ready === true;
}
export function CommunicationEvidenceReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = read(advisory);
  if (!data) return <p role="status" className="text-amber-300">This communication is an older or unverifiable draft. Run A43 again before approving it.</p>;
  return <section aria-label="Communication evidence review" className="space-y-2">
    <p>Portal-only draft. Approval is for the proposal, not sending. Independently confirm the recipient and approved template in Communications.</p>
    <dl><div><dt>Staff-only topic</dt><dd>{data.topic}</dd></div>
      <div><dt>Recorded case status</dt><dd>{data.caseStatus}</dd></div>
      <div><dt>Template</dt><dd>{data.template === 'DOCUMENT_REMINDER' ? 'Document request reminder' : 'Case update'}</dd></div>
    </dl>
    {data.items.length > 0 && <div><p>Staff-only requested item notes (not included in draft)</p><ul>{data.items.map(item => <li key={item}>{item}</li>)}</ul></div>}
    {data.rows.length > 0 && <ul aria-label="Selected recorded requests">{data.rows.map(row =>
      <li key={row.requirement_id} className="break-all">{row.requirement_id} · {row.status}</li>)}</ul>}
    {data.blockers.length > 0 && <ul aria-label="Communication blockers" className="text-amber-300">{data.blockers.map(code =>
      <li key={code}>{A43_BLOCKERS[code as keyof typeof A43_BLOCKERS]}</li>)}</ul>}
    <div aria-label="Message preview" className="whitespace-pre-wrap break-words">{data.message}</div>
    <ul aria-label="Recipient confirmation checklist">{data.checklist.map(item => <li key={item}>{item}</li>)}</ul>
  </section>;
}
