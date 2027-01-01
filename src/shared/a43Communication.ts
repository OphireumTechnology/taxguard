/** Fixed portal-only drafts. The caller supplies neither subject, destination nor message body. */
export const A43_TEMPLATE_REVISION = 'A43-portal-v1';
export const A43_BLOCKERS = {
  REQUEST_SELECTION_REQUIRED: 'Select exact open request IDs from the case collection checklist.',
  REQUEST_MANIFEST_UNAVAILABLE: 'The current case document request list is unavailable.',
  REQUEST_NOT_ACTIONABLE: 'One or more selected requests are missing, pending review, resolved or outside the required collection.',
} as const;
export const A43_CHECKLIST = [
  'Confirm the client and engagement year', 'Verify the portal recipient and access',
  'Check the template and recorded case status', 'Obtain staff approval before sending',
] as const;

export function communicationPortalMessage(year: number, template: 'CASE_UPDATE' | 'DOCUMENT_REMINDER', count: number) {
  const label = template === 'DOCUMENT_REMINDER' ? 'Document request reminder' : 'Case update';
  const message = template === 'CASE_UPDATE'
    ? 'Please check the current status of your engagement in the secure Client Portal.'
    : count > 0
      ? 'Please review the outstanding document request(s) for your engagement in the secure Client Portal and provide the requested items there.'
      : 'Please check the document request list in the secure Client Portal.';
  return ['Subject: TaxGuard ' + label + ' (' + year + ')', '', 'Hello,', message,
    'Please do not send sensitive tax documents by regular email.'].join('\n');
}

export function communicationChecklist(template: 'CASE_UPDATE' | 'DOCUMENT_REMINDER') {
  const checklist: string[] = [...A43_CHECKLIST];
  if (template === 'DOCUMENT_REMINDER') checklist.splice(2, 0, 'Confirm each selected document request is still outstanding');
  return checklist;
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

/** Structural validation for the review UI; live case/request authorization is server-only. */
export function readA43Communication(data: unknown, year: number, stage: number) {
  if (!object(data) || data.communication_schema !== 'A43-v2' || data.template_revision !== A43_TEMPLATE_REVISION ||
      !Number.isSafeInteger(year) || data.tax_year !== year || data.workflow_stage !== stage ||
      ![1, 2, 3, 4, 15, 18].includes(stage) || typeof data.case_status !== 'string' ||
      !['ACTIVE', 'IN_REVIEW', 'READY'].includes(data.case_status) || !hex(data.case_binding) ||
      (data.template !== 'CASE_UPDATE' && data.template !== 'DOCUMENT_REMINDER') ||
      typeof data.topic !== 'string' || !strings(data.requested_items) || !strings(data.requirement_ids) ||
      data.requirement_ids.length > 25 || new Set(data.requirement_ids).size !== data.requirement_ids.length ||
      !Array.isArray(data.selected_requirements) || !strings(data.approval_blockers) ||
      data.recipient_role !== 'client' || data.recipient_contact_verified !== false ||
      data.approved_template_verified !== false || data.outbound_sent !== false || data.external_submission_allowed !== false) return null;
  const ids = data.requirement_ids;
  const rows: { requirement_id: string; status: string }[] = [];
  for (const raw of data.selected_requirements) {
    if (!object(raw) || typeof raw.requirement_id !== 'string' || !ids.includes(raw.requirement_id) ||
        typeof raw.status !== 'string' || !['EXPECTED','MISSING','REQUESTED','INCOMPLETE','INVALID','REJECTED',
          'WRONG_YEAR','WRONG_TAXPAYER','DUPLICATE','SUPERSEDED'].includes(raw.status) ||
        rows.some(r => r.requirement_id === raw.requirement_id)) return null;
    rows.push({ requirement_id: raw.requirement_id, status: raw.status });
  }
  const manifest = data.manifest_ref;
  if (manifest !== null && (!object(manifest) || typeof manifest.manifest_id !== 'string' ||
      typeof manifest.manifest_version !== 'number' || !Number.isSafeInteger(manifest.manifest_version) ||
      manifest.manifest_version < 1 || !hex(manifest.digest))) return null;
  const blockers: string[] = [];
  if (data.template === 'DOCUMENT_REMINDER') {
    if (!ids.length) blockers.push('REQUEST_SELECTION_REQUIRED');
    if (manifest === null) blockers.push('REQUEST_MANIFEST_UNAVAILABLE');
    if (manifest !== null && ids.length && rows.length !== ids.length) blockers.push('REQUEST_NOT_ACTIONABLE');
  } else if (ids.length || rows.length || data.requested_items.length || manifest !== null) return null;
  if (data.template === 'DOCUMENT_REMINDER' && !ids.length && !data.requested_items.length) return null;
  if (manifest === null && rows.length) return null;
  if (JSON.stringify(blockers) !== JSON.stringify(data.approval_blockers) ||
      data.communication_review_ready !== (blockers.length === 0) ||
      data.draft_message !== communicationPortalMessage(year, data.template, blockers.length ? 0 : rows.length) ||
      JSON.stringify(data.recipient_checklist) !== JSON.stringify(communicationChecklist(data.template))) return null;
  return { topic: data.topic, items: data.requested_items, rows, blockers, template: data.template,
    caseStatus: data.case_status, message: data.draft_message as string, manifest,
    checklist: data.recipient_checklist as string[], ready: blockers.length === 0 };
}
