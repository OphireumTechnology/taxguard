import type { WorkforceCaseRecord } from './contracts';
import { WorkforceError } from './contracts';
import { validA10Principal } from '../../../shared/a10ReviewHistory';

/** A bounded metadata-only projection. The hash comes from PostgreSQL's canonical file contents, never the request. */
export type RecordedArchiveSnapshot = {
  tenant_id:string; client_id:string; tax_case_id:string; tax_year:number; case_record_id:string;
  engagement_id:string; active_stage:number; case_status:WorkforceCaseRecord['status'];
  seal: { seal_id:string; seal_no:number; recorded_sha256:string; recomputed_sha256:string;
    item_count:number; actual_item_count:number } | null;
  canonical_check_matches:boolean; live_sha256:string; case_facts_sha256:string; live_item_count:number; invalid_live_items:number;
  open_points:number; current_workpapers:number; unapproved_workpapers:number; stale_workpapers:number;
  current_returns:number; approved_returns:number;
};
const count = (x:unknown):x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const digest = (x:unknown):x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const invalid = ():never => { throw new WorkforceError('ARCHIVE_RECORDED_EVIDENCE_INVALID',409); };

/** Project every field explicitly: no unexpected data can be persisted or returned from the database adapter. */
export function validateArchiveSnapshot(value:RecordedArchiveSnapshot|null, c:WorkforceCaseRecord):RecordedArchiveSnapshot|null {
  if (value === null) return null;
  if (!value || value.tenant_id!==c.tenant_id || value.client_id!==c.client_id || value.tax_case_id!==c.tax_case_id ||
      value.tax_year!==c.tax_year || value.case_record_id!==c.case_record_id || value.engagement_id!==c.engagement_id ||
      value.active_stage!==c.active_stage || value.case_status!==c.status || typeof value.canonical_check_matches!=='boolean' || !digest(value.live_sha256) || !digest(value.case_facts_sha256) ||
      ![value.live_item_count,value.invalid_live_items,value.open_points,value.current_workpapers,
        value.unapproved_workpapers,value.stale_workpapers,value.current_returns,value.approved_returns].every(count) ||
      value.invalid_live_items>value.live_item_count || value.unapproved_workpapers>value.current_workpapers ||
      value.stale_workpapers>value.current_workpapers || value.approved_returns>value.current_returns) invalid();
  const s=value.seal;
  if (s!==null && (!s || !validA10Principal(s.seal_id) || !count(s.seal_no) || s.seal_no<1 ||
      !digest(s.recorded_sha256) || !digest(s.recomputed_sha256) || !count(s.item_count) || s.item_count<1 ||
      !count(s.actual_item_count))) invalid();
  return {
    tenant_id:c.tenant_id,client_id:c.client_id,tax_case_id:c.tax_case_id,tax_year:c.tax_year,
    case_record_id:c.case_record_id,engagement_id:c.engagement_id,active_stage:c.active_stage,case_status:c.status,
    seal:s===null?null:{seal_id:s.seal_id,seal_no:s.seal_no,recorded_sha256:s.recorded_sha256,
      recomputed_sha256:s.recomputed_sha256,item_count:s.item_count,actual_item_count:s.actual_item_count},
    canonical_check_matches:value.canonical_check_matches,live_sha256:value.live_sha256,case_facts_sha256:value.case_facts_sha256,live_item_count:value.live_item_count,invalid_live_items:value.invalid_live_items,
    open_points:value.open_points,current_workpapers:value.current_workpapers,unapproved_workpapers:value.unapproved_workpapers,
    stale_workpapers:value.stale_workpapers,current_returns:value.current_returns,approved_returns:value.approved_returns,
  };
}

/** Acknowledgement is of recorded integrity/completeness metadata, never statutory retention or an archive lock. */
export function reviewRecordedArchive(s:RecordedArchiveSnapshot|null) {
  const blockers:string[]=[];
  if (!s) blockers.push('ARCHIVE_RECORDS_UNAVAILABLE');
  else {
    const seal=s.seal;
    if (!seal) blockers.push('CASE_FILE_SEAL_MISSING');
    else {
      if (!s.canonical_check_matches) blockers.push('CASE_FILE_CANONICAL_CHECK_FAILED');
      if (seal.recorded_sha256!==seal.recomputed_sha256 || seal.item_count!==seal.actual_item_count)
        blockers.push('CASE_FILE_SEAL_INTEGRITY_MISMATCH');
      // Exact equality also detects additions. The existing general file-check's intact flag tolerates additions.
      if (seal.recorded_sha256!==s.live_sha256 || seal.item_count!==s.live_item_count)
        blockers.push('CASE_FILE_CONTENTS_CHANGED');
    }
    if (s.invalid_live_items>0) blockers.push('CASE_FILE_INVALID_ITEM');
    if (s.live_item_count===0) blockers.push('CASE_FILE_EMPTY');
    if (s.open_points>0) blockers.push('CASE_OPEN_POINTS');
    if (s.current_workpapers===0 || s.unapproved_workpapers>0) blockers.push('WORKPAPER_REVIEW_INCOMPLETE');
    if (s.stale_workpapers>0) blockers.push('WORKPAPER_EVIDENCE_STALE');
    if (s.current_returns===0 || s.approved_returns!==s.current_returns) blockers.push('RETURN_REVIEW_INCOMPLETE');
  }
  return {recorded_archive_snapshot:s,recorded_archive_blockers:blockers,
    recorded_acknowledgement_allowed:blockers.length===0,
    acknowledgement_scope:'RECORDED_CASE_FILE_ONLY',archive_policy_verified:false,archive_authorized:false,
    retention_period_assigned:false,case_archived:false};
}
