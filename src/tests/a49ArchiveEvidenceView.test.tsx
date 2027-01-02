import {test,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {A49ArchiveEvidenceView,canAcknowledgeArchiveEvidence} from '../components/workspace/A49ArchiveEvidenceView';
const scope={tenant_id:'tenant',client_id:'client',tax_case_id:'case',tax_year:2025};
const sha='a'.repeat(64);
const sample={scope,structured_data:{recorded_archive_snapshot:{...scope,seal:{seal_id:'seal-49',seal_no:1,item_count:3,actual_item_count:3,recorded_sha256:sha,recomputed_sha256:sha},
  canonical_check_matches:true,live_sha256:sha,case_facts_sha256:'b'.repeat(64),live_item_count:3,invalid_live_items:0,open_points:0,current_workpapers:1,unapproved_workpapers:0,stale_workpapers:0,current_returns:1,approved_returns:1},
  recorded_archive_blockers:[],recorded_acknowledgement_allowed:true,acknowledgement_scope:'RECORDED_CASE_FILE_ONLY',archive_authorized:false}};
test('shows recorded seal and explicitly limits acknowledgement to metadata',()=>{
  expect(canAcknowledgeArchiveEvidence(sample)).toBe(true);
  const html=renderToStaticMarkup(<A49ArchiveEvidenceView advisory={sample}/>);
  expect(html).toContain('aria-label="Recorded case-file review"');
  expect(html).toContain('Current file items');
  expect(html).toContain('archive authorization still require separate human verification');
});
test('legacy, foreign or altered seal cannot offer acknowledgement',()=>{
  expect(canAcknowledgeArchiveEvidence({scope,structured_data:{recorded_acknowledgement_allowed:true}})).toBe(false);
  const foreign={...sample,scope:{...scope,client_id:'foreign'}};
  expect(canAcknowledgeArchiveEvidence(foreign)).toBe(false);
  expect(renderToStaticMarkup(<A49ArchiveEvidenceView advisory={foreign}/>)).toContain('Recorded evidence unavailable.');
  expect(canAcknowledgeArchiveEvidence({...sample,structured_data:{...sample.structured_data,
    recorded_archive_snapshot:{...sample.structured_data.recorded_archive_snapshot,live_item_count:4}}})).toBe(false);
  expect(canAcknowledgeArchiveEvidence({...sample,structured_data:{...sample.structured_data,
    recorded_archive_blockers:['CASE_OPEN_POINTS']}})).toBe(false);
  expect(canAcknowledgeArchiveEvidence({...sample,structured_data:{...sample.structured_data,
    recorded_archive_snapshot:{...sample.structured_data.recorded_archive_snapshot,canonical_check_matches:false}}})).toBe(false);
});
