/**
 * What follows after a return: letters from tax offices (proposal 20261226110000) and the renewal for the next
 * year (proposal 20261226120000). Every rule is checked in the database. Nothing here contacts a tax office.
 */
import { isDatabaseInputError } from '../../databaseInputError';
import { createHash } from 'node:crypto';
import { VaultIntegrationError } from '../documents/vaultIntegrations';
import { derivedNoteId, PracticeStoreError, type PracticeRpcClient } from './practiceStore';

export interface NoticeInput { agency: string; jurisdiction?: string; noticeCode: string; noticeDate: string; receivedDate: string; responseDue?: string | null;
  amountCents?: number | null; summary: string; documentId?: string | null }
export interface NoticeRecord extends NoticeInput { noticeId: string; status: string; outcome: string | null; overdue: boolean; recordedBy: string; preparedBy: string | null;
  closedBy: string | null; lastReason: string | null; version: number; sentByTaxGuard: false }
export interface ExceptionInput { kind: string; summary: string; documentId?: string | null }
export interface ExceptionRecord extends ExceptionInput { exceptionId: string; documentVersion: number | null; status: 'OPEN' | 'ANSWERED' | 'CLOSED'; version: number; openedBy: string; openedAt: string;
  canClose: boolean; history: Array<{ action: 'ANSWERED' | 'RETURNED' | 'CLOSED'; note: string; by: string; at: string }> }
export interface RenewalResult { renewalId: string; engagementId: string; fromYear: number; toYear: number; created: boolean }

export interface SealItem { kind: string; id: string; version: number; sha256: string }
/** What the last comparison of the stored files with their checksums showed. */
export interface CaseFileBytes { documents: number; matches: number; neverChecked: number; oldestCheck: string | null; problems: Array<{ id: string; version: number; outcome: 'DIFFERS' | 'UNREADABLE'; at: string }> }
/** Files read in one request: at most 20 of 25 MB, one after the other. */
const FILES_AT_ONCE = 20;
export interface CaseFileSeal { sealId: string; sha256: string; itemCount: number; sealedBy: string; sealedAt: string }

const FORBIDDEN = new Set(['CASE_EXCEPTION_REVIEWER_REQUIRED', 'CASE_FILE_SEAL_DENIED', 'NOTICE_REVIEWER_REQUIRED', 'RENEWAL_REVIEWER_REQUIRED', 'PRACTICE_ACCESS_DENIED', 'PRACTICE_MANAGER_REQUIRED']);
const CONFLICT = new Set(['CASE_EXCEPTION_CONFLICT', 'CASE_EXCEPTION_VERSION_CONFLICT', 'CASE_EXCEPTION_STATUS_INVALID', 'CASE_EXCEPTION_DOCUMENT_UNAVAILABLE', 'CASE_NOT_ACTIVE', 'CASE_FILE_EMPTY', 'NOTICE_CONFLICT', 'NOTICE_ALREADY_RECORDED', 'NOTICE_VERSION_CONFLICT', 'NOTICE_STATUS_INVALID', 'RENEWAL_ITEM_CONFLICT', 'RENEWAL_ITEM_DECIDED',
  'RENEWAL_YEAR_NOT_STARTED', 'PRACTICE_IDEMPOTENCY_CONFLICT', 'CLIENT_NOT_ACTIVE', 'NOTICE_DOCUMENT_UNAVAILABLE']);
const statusOf = (code: string) => FORBIDDEN.has(code) ? 403 : CONFLICT.has(code) ? 409 : code.endsWith('_NOT_FOUND') ? 404 : 400;

export class CaseFollowUpStore {
  /** `readFile` gives the stored bytes of a private path; without it no file can be compared. */
  constructor(private readonly client: PracticeRpcClient, private readonly readFile?: (path: string) => Promise<Buffer>) {}
  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    let response;
    try { response = await this.client.rpc(name, args); } catch { throw new PracticeStoreError('CASE_FOLLOW_UP_UNAVAILABLE', 503); }
    if (response?.error) {
      const { code, message } = response.error;
      if (code === '55P03' || code === '40001' || code === '40P01') throw new PracticeStoreError('CASE_BUSY', 409);
      if (code === 'P0001' && typeof message === 'string' && /^[A-Z0-9_]{3,64}$/.test(message)) throw new PracticeStoreError(message, statusOf(message));
      if (isDatabaseInputError(response.error, args)) throw new PracticeStoreError('INPUT_INVALID', 400);
      throw new PracticeStoreError('CASE_FOLLOW_UP_UNAVAILABLE', 503);
    }
    return response?.data as T;
  }
  /** Open points of a case (proposal 20270101120000). While one is not closed, no return of the case is approved. */
  async openException(tenantId: string, caseId: string, actor: string, key: string, input: ExceptionInput) {
    return this.call<{ exceptionId: string; created: boolean }>('taxguard_case_exception_open', { p_tenant: tenantId, p_case: caseId, p_actor: actor,
      p_exception: derivedNoteId(tenantId, 'exception|' + caseId, actor, key), p_input: input });
  }
  moveException(tenantId: string, caseId: string, actor: string, exceptionId: string, change: { action: string; version: number; note: string }) {
    return this.call<{ exceptionId: string; status: string; version: number }>('taxguard_case_exception_move', { p_tenant: tenantId, p_case: caseId, p_actor: actor, p_exception: exceptionId,
      p_action: change.action, p_version: change.version, p_note: change.note });
  }
  async listExceptions(tenantId: string, caseId: string, actor: string) {
    return (await this.call<ExceptionRecord[]>('taxguard_case_exception_list', { p_tenant: tenantId, p_case: caseId, p_actor: actor })) ?? [];
  }
  async recordNotice(tenantId: string, caseId: string, actor: string, key: string, input: NoticeInput) {
    return this.call<{ noticeId: string; created: boolean }>('taxguard_notice_record', { p_tenant: tenantId, p_case: caseId, p_actor: actor,
      p_notice: derivedNoteId(tenantId, 'notice|' + caseId, actor, key), p_input: input });
  }
  moveNotice(tenantId: string, caseId: string, actor: string, noticeId: string, change: { to: string; version: number; outcome?: string; reason?: string }) {
    return this.call<{ noticeId: string; status: string; version: number }>('taxguard_notice_move', { p_tenant: tenantId, p_case: caseId, p_actor: actor, p_notice: noticeId,
      p_to: change.to, p_version: change.version, p_outcome: change.outcome ?? null, p_reason: change.reason ?? null });
  }
  listNotices(tenantId: string, caseId: string, actor: string) {
    return this.call<NoticeRecord[]>('taxguard_notice_list', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  /** One next year for each case: asked again, it answers with the one that exists. */
  renew(tenantId: string, caseId: string, actor: string) {
    return this.call<RenewalResult>('taxguard_case_renew', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  async proposeItem(tenantId: string, caseId: string, actor: string, key: string, item: { category: string; description: string; amountCents?: number | null }) {
    return this.call<{ itemId: string; created: boolean }>('taxguard_renewal_item_propose', { p_tenant: tenantId, p_case: caseId, p_actor: actor,
      p_item: derivedNoteId(tenantId, 'renewal|' + caseId, actor, key), p_category: item.category, p_description: item.description, p_amount_cents: item.amountCents ?? null });
  }
  decideItem(tenantId: string, caseId: string, actor: string, itemId: string, decision: string, reason: string) {
    return this.call<{ itemId: string; status: string }>('taxguard_renewal_item_decide', { p_tenant: tenantId, p_case: caseId, p_actor: actor, p_item: itemId, p_decision: decision, p_reason: reason });
  }
  renewal(tenantId: string, caseId: string, actor: string) {
    return this.call<(Omit<RenewalResult, 'created'> & { engagementStatus: string; items: Array<Record<string, unknown>> }) | null>('taxguard_renewal_get', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  /** A list of every file of the case with its checksum. It keeps nothing safe by itself: it proves later what changed. */
  sealFile(tenantId: string, caseId: string, actor: string) {
    return this.call<CaseFileSeal & { created: boolean }>('taxguard_case_file_seal', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  seals(tenantId: string, caseId: string, actor: string) {
    return this.call<CaseFileSeal[]>('taxguard_case_file_seals_list', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  checkSeal(tenantId: string, caseId: string, actor: string, sealId: string) {
    return this.call<{ intact: boolean; changed: SealItem[]; missing: SealItem[]; added: SealItem[] }>('taxguard_case_file_check', { p_tenant: tenantId, p_case: caseId, p_actor: actor, p_seal: sealId });
  }
  fileBytes(tenantId: string, caseId: string, actor: string) {
    return this.call<CaseFileBytes>('taxguard_case_file_bytes_state', { p_tenant: tenantId, p_case: caseId, p_actor: actor });
  }
  /**
   * Reads the next stored files of the case and lets the database compare them. Asked again with the same `since` until
   * nothing remains. One file that cannot be read is a result; a store that does not answer is an outage and records nothing.
   */
  async compareFiles(tenantId: string, caseId: string, actor: string, since?: string) {
    const who = { p_tenant: tenantId, p_case: caseId, p_actor: actor };
    const next = await this.call<{ since: string; files: Array<{ documentId: string; version: number; storagePath: string | null }> }>('taxguard_case_file_bytes_next', { ...who, p_since: since ?? null, p_limit: FILES_AT_ONCE });
    if (!next.files.length) return { since: next.since, checked: 0, remaining: 0 };
    if (!this.readFile) throw new PracticeStoreError('VAULT_STORAGE_UNAVAILABLE', 503);
    const observed: Array<{ documentId: string; version: number; sha256: string | null }> = [];
    for (const f of next.files) {
      let sha256: string | null = null;
      try { if (f.storagePath) sha256 = createHash('sha256').update(await this.readFile(f.storagePath)).digest('hex'); }
      catch (e) { if (!(e instanceof VaultIntegrationError) || e.code !== 'VAULT_STORAGE_READ_FAILED') throw new PracticeStoreError('VAULT_STORAGE_UNAVAILABLE', 503); }
      observed.push({ documentId: f.documentId, version: f.version, sha256 });
    }
    return { since: next.since, ...await this.call<{ checked: number; remaining: number }>('taxguard_case_file_bytes_record', { ...who, p_since: next.since, p_observed: observed }) };
  }
}
