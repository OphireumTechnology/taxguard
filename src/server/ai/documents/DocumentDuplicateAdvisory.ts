import { isDeepStrictEqual } from 'node:util';
import { digest } from '../gateway/ModelPromptResolver';
import { GovernanceError } from '../governance/contracts';
import type { EvidenceMetadata } from '../capabilities/contracts';
import type { GovernedCapabilityExecutor } from '../capabilities/GovernedCapabilityExecutor';
import type { AdvisoryHandler } from '../orchestration/contracts';

const validDocumentId = (id: unknown): id is string => typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

// Require explicit data fields so validation and receipt hashing see the same values.
function exactDataFields(value: unknown, fields: readonly string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).length === fields.length && fields.every(field => {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    return descriptor?.enumerable === true && 'value' in descriptor;
  });
}

/** Equal hashes indicate equal recorded bytes, never fraud, classification or verified tax facts. */
export function inspectSelectedDocumentDuplicates(evidence: readonly EvidenceMetadata[]) {
  if(!Array.isArray(evidence)||!evidence.length||evidence.length>10)throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
  // Reject sparse, accessor-backed or custom collections before iteration or hashing.
  if (Object.getPrototypeOf(evidence) !== Array.prototype ||
      Reflect.ownKeys(evidence).length !== evidence.length + 1) {
    throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
  }
  for (let i = 0; i < evidence.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(evidence, i);
    if (!slot?.enumerable || !('value' in slot)) throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
  }
  const groups = new Map<string, Set<string>>();
  const sources = new Set<string>();
  const documents = new Map<string, EvidenceMetadata>();
  for(const row of evidence) {
    if(!exactDataFields(row, ['document_record_id','document_status','document_version','quarantine_status','source_hash','source_id'])||
      typeof row.source_hash !== 'string'||!/^[a-f0-9]{64}$/.test(row.source_hash)||!Number.isSafeInteger(row.document_version)||row.document_version<1||
      !['RELEASED','VERIFIED'].includes(row.document_status)||row.quarantine_status!=='CLEAN'||
      ![row.source_id,row.document_record_id].every(validDocumentId))throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    const sourceId = row.source_id.toLowerCase();
    const documentId = row.document_record_id.toLowerCase();
    if (sources.has(sourceId)) throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    sources.add(sourceId);
    const previous=documents.get(documentId);
    if (previous && (previous.source_hash !== row.source_hash || previous.document_version !== row.document_version ||
        previous.document_status !== row.document_status)) {
      throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    }
    documents.set(documentId, row);
    const group=groups.get(row.source_hash)??new Set<string>();
    group.add(documentId);groups.set(row.source_hash,group);
  }
  return {status:'ADVISORY' as const,coverage:'SELECTED_AUTHORIZED_DOCUMENTS_ONLY' as const,
    human_review_required:true as const,fraud_assessed:false as const,authoritative_mutation:false as const,
    duplicate_groups:[...groups].filter(([,ids])=>ids.size>1).map(([hash,ids])=>({source_hash:hash,document_record_ids:[...ids].sort()})).sort((a,b)=>a.source_hash.localeCompare(b.source_hash))};
}

/** Fixed server-owned operation; no model-selected handler, provider, content export or deletion. */
export function createDocumentDuplicateHandler(executor:GovernedCapabilityExecutor,token:string):AdvisoryHandler {
  return async(context,signal)=>{
    if(context.agent_id!=='A10'||context.purpose!=='DOCUMENT_DUPLICATE_CHECK'||context.workflow_stage!==3)throw new GovernanceError('AI_AGENT_MAPPING_DENIED');
    const {root_id, operation_id} = context;
    if (!root_id || !operation_id) throw new GovernanceError('AI_AGENT_MAPPING_DENIED');
    if (signal?.aborted) throw new GovernanceError('AI_OPERATION_CANCELLED', 409);
    const ids = context.evidence_source_ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10) {
      throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    }
    const selected = [...ids];
    if (!selected.every(validDocumentId)) throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    const requested = new Set(selected.map(id => id.toLowerCase()));
    if (requested.size !== selected.length) throw new GovernanceError('AI_DOCUMENT_METADATA_INVALID');
    const inputHash = digest({ source_ids: selected });
    const scope = context.scope;
    const validId = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.trim() === value;
    if (!scope || ![scope.tenant_id, scope.client_id, scope.tax_case_id, root_id, operation_id, context.decision_id].every(validId) ||
        !Number.isSafeInteger(scope.tax_year) || scope.tax_year <= 0 || !Number.isSafeInteger(context.attempt) || context.attempt < 0) {
      throw new GovernanceError('AI_AGENT_MAPPING_DENIED');
    }
    // Keep caller and executor state independent throughout the asynchronous read.
    const original = structuredClone(context);
    const readContext = structuredClone(original);
    const result=await executor.execute(token,{context:readContext,proposal:{capability_id:'document.read',version:'1',arguments:{source_ids:[...selected]}}},signal);
    if (signal?.aborted) throw new GovernanceError('AI_OPERATION_CANCELLED', 409);
    if (!isDeepStrictEqual(original, context) || !isDeepStrictEqual(original, readContext)) {
      throw new GovernanceError('AI_AGENT_MAPPING_DENIED');
    }
    if (!exactDataFields(result?.output, ['capability_id', 'evidence']) ||
        result.output.capability_id !== 'document.read' ||
        // This direct read has no model gateway correlation. Older receipts omit both IDs.
        result.provenance?.run_id != null || result.provenance?.attempt_id != null ||
        result.provenance?.root_id !== root_id || result.provenance?.operation_id !== operation_id ||
        result.provenance.capability_version !== '1' ||
        result.provenance.input_hash !== inputHash ||
        result.status !== 'ADVISORY' || result.human_review_required !== true ||
        result.authoritative_mutation !== false || result.provider_export_allowed !== false) {
      throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
    }
    const report=inspectSelectedDocumentDuplicates(result.output.evidence);
    // Hash only bounded, validated metadata. Serialization must never invoke evidence getters.
    if (result.provenance.output_hash !== digest(result.output)) {
      throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
    }
    // Metadata validation above enforces distinct returned sources. Order is immaterial.
    const returned = result.output.evidence;
    if (returned.length !== requested.size || returned.some(row => !requested.has(row.source_id.toLowerCase()))) {
      throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
    }
    // The authorization snapshot can include other documents. Bind only the selected sources.
    const snapshot = result.provenance.evidence;
    if (!Array.isArray(snapshot)) throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
    const pending = new Map(returned.map(row => [row.source_id.toLowerCase(), row] as const));
    for (const entry of snapshot) {
      if (!validDocumentId(entry?.source_id)) throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
      const key = entry.source_id.toLowerCase();
      if (!requested.has(key)) continue;
      const row = pending.get(key);
      if (!row || !validDocumentId(entry.document_record_id) ||
          row.document_record_id.toLowerCase() !== entry.document_record_id.toLowerCase() ||
          row.document_version !== entry.document_version || row.source_hash !== entry.source_hash ||
          row.document_status !== entry.document_status || row.quarantine_status !== entry.quarantine_status) {
        throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
      }
      pending.delete(key);
    }
    if (pending.size) throw new GovernanceError('AI_INVALID_STRUCTURED_OUTPUT');
    return {operation_id,agent_id:'A10',status:'ADVISORY',human_review_required:true,action_executed:false,
      evidence_source_ids:selected,finding_codes:report.duplicate_groups.length?['EVIDENCE_REQUIRED']:['REVIEW_REQUIRED']};
  };
}
