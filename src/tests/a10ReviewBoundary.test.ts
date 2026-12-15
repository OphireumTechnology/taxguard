import { expect, it } from 'vitest';
import { hasA10ReviewBoundary } from '../server/ai/workforce/a10DuplicateWorkflow';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const base = {
  agent_id: 'A10', workflow_stage: 3, batch_id: 'BATCH_1_FOUNDATION_COLLECTION',
  status: 'ADVISORY', output_audience: 'STAFF_REVIEWER', requested_by: 'maker',
  human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
};
function accepts(change: Record<string, unknown>) {
  return hasA10ReviewBoundary({ ...base, ...change } as unknown as WorkforceAdvisoryOutput);
}
it('accepts the generated A10 review policy', () => expect(accepts({})).toBe(true));
for (const change of [
  { agent_id: 'A39' }, { workflow_stage: 4 }, { batch_id: 'other' },
  { status: 'RESERVED' }, { output_audience: 'CLIENT' }, { requested_by: '  ' },
  { human_review_required: false }, { authoritative_mutation: true },
  { external_submission_allowed: true }, { external_submission_allowed: undefined },
]) {
  it('rejects a changed or missing ' + Object.keys(change)[0] + ' value ' + Object.values(change)[0],
    () => expect(accepts(change)).toBe(false));
}
