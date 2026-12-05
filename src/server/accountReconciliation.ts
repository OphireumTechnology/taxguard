/**
 * TaxGuard Master Recovery 11.0 — Administrator-Controlled Existing Account Reconciliation
 *
 * Safely inspects and idempotently repairs incomplete client provisioning records
 * resulting from partial production schema deployments without losing existing client IDs,
 * merging conflicting identities, deleting auth accounts, or exposing PII.
 */

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AuthorityError, safeId } from './taxguard/authority.repository';

export type ReconciliationClassification =
  | 'CONSISTENT'
  | 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER'
  | 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH'
  | 'CONFLICT_MANUAL_REVIEW_REQUIRED';

export interface UnprovisionedVerifiedAccountInput {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface ReconciliationRequest {
  tenantId: string;
  actorUid: string;
  actorRole: string;
  accountUids?: string[];
  unprovisionedVerifiedAccounts?: UnprovisionedVerifiedAccountInput[];
  reason?: string;
}

export interface SanitizedAccountReconciliationItem {
  uid: string;
  clientId: string | null;
  classification: ReconciliationClassification;
  missingArtifacts: string[];
  conflictReasons: string[];
  actionTaken: 'NONE' | 'REPAIRED_ARTIFACTS' | 'PROVISIONED_CLIENT' | 'SKIPPED_CONFLICT';
}

export interface ReconciliationSummary {
  mode: 'PREVIEW' | 'EXECUTE';
  tenantId: string;
  inspectedCount: number;
  consistentCount: number;
  repairableCount: number;
  conflictCount: number;
  repairedCount: number;
  items: SanitizedAccountReconciliationItem[];
  checkedAt: string;
  auditPersisted?: boolean;
  truncated?: boolean;
}

interface IdentityRow {
  uid: string;
  tenant_id: string;
  user_data: Record<string, any> | null;
}

interface MemberRow {
  tenant_id: string;
  uid: string;
  role: string;
  status: string;
  client_id: string | null;
}

interface ClientRow {
  tenant_id: string;
  client_id: string;
  owner_uid: string;
  name: string;
  email: string;
  status: string;
}

interface UserRow {
  id: string;
  tenant_id: string;
  email: string;
  supabase_uid?: string | null;
}

interface ProvisionRow {
  provision_id: string;
  tenant_id: string;
  user_id: string;
  client_id: string;
  state: string;
}

interface DossierRow {
  dossier_id: string;
  tenant_id: string;
  client_id: string;
  user_id: string;
  status: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLIENT_ID_RE = /^[A-Z0-9]{3,9}$/;
const MAX_ACCOUNTS_PER_BATCH = 100;
const RECONCILIATION_PAGE_SIZE = 250;
const MAX_TENANT_SCAN_ROWS = 50_000;

function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isCleanText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !/[\x00-\x1f\x7f]/.test(value);
}

function validateReason(reason: unknown): string {
  if (typeof reason !== 'string') {
    throw new AuthorityError('RECONCILIATION_REASON_REQUIRED', 400);
  }
  const trimmed = reason.trim();
  if (trimmed.length < 10 || trimmed.length > 500 || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new AuthorityError('RECONCILIATION_REASON_INVALID', 400);
  }
  return trimmed;
}

function validateAccountUids(accountUids?: unknown): string[] | undefined {
  if (accountUids === undefined) return undefined;
  if (!Array.isArray(accountUids) || accountUids.length > MAX_ACCOUNTS_PER_BATCH) {
    throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
  }
  const unique = new Set<string>();
  for (const uid of accountUids) {
    if (typeof uid !== 'string') throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
    safeId(uid);
    unique.add(uid);
  }
  return Array.from(unique);
}

function validateUnprovisionedInputs(raw?: unknown): UnprovisionedVerifiedAccountInput[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_ACCOUNTS_PER_BATCH) {
    throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
  }
  const seenUids = new Set<string>();
  const seenEmails = new Set<string>();
  const validated: UnprovisionedVerifiedAccountInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.uid !== 'string') throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
    safeId(e.uid);
    const email = normalizeEmail(e.email);
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    if (!EMAIL_RE.test(email) || email.length > 255 || /[\x00-\x1f\x7f]/.test(email)) {
      throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
    }
    if (!isCleanText(name, 255) || typeof e.emailVerified !== 'boolean') {
      throw new AuthorityError('RECONCILIATION_INPUT_INVALID', 400);
    }
    if (seenUids.has(e.uid) || seenEmails.has(email)) {
      throw new AuthorityError('RECONCILIATION_DUPLICATE_INPUT', 400);
    }
    seenUids.add(e.uid);
    seenEmails.add(email);
    validated.push({ uid: e.uid, email, name, emailVerified: e.emailVerified });
  }
  return validated;
}

async function fetchTenantState(client: SupabaseClient, tenantId: string, uidFilter?: string[]) {
  let truncated = false;

  const queryTable = async <T>(
    table: string,
    selectCols: string,
    orderCol: string,
    filterCol?: string
  ): Promise<T[]> => {
    if (uidFilter && uidFilter.length > 0 && filterCol) {
      let q: any = client.from(table).select(selectCols).eq('tenant_id', tenantId);
      q = q.in(filterCol, uidFilter);
      if (typeof q.order === 'function') {
        q = q.order(orderCol, { ascending: true });
      }
      const { data, error } = await q;
      if (error) {
        throw new AuthorityError('ACCOUNT_RECONCILIATION_STORE_UNAVAILABLE', 503);
      }
      return (Array.isArray(data) ? data : []) as T[];
    }

    // MR12-007: Deterministic range pagination across the full tenant dataset
    // so tenants with >100 accounts are never silently truncated.
    const probeQuery: any = client.from(table).select(selectCols).eq('tenant_id', tenantId);
    const supportsPagination = typeof probeQuery.range === 'function';

    if (!supportsPagination) {
      const { data, error } = await probeQuery;
      if (error) {
        throw new AuthorityError('ACCOUNT_RECONCILIATION_STORE_UNAVAILABLE', 503);
      }
      return (Array.isArray(data) ? data : []) as T[];
    }

    const collected: T[] = [];
    let offset = 0;
    while (offset < MAX_TENANT_SCAN_ROWS) {
      let pageQuery: any = client.from(table).select(selectCols).eq('tenant_id', tenantId);
      if (typeof pageQuery.order === 'function') {
        pageQuery = pageQuery.order(orderCol, { ascending: true });
      }
      pageQuery = pageQuery.range(offset, offset + RECONCILIATION_PAGE_SIZE - 1);
      const { data, error } = await pageQuery;
      if (error) {
        throw new AuthorityError('ACCOUNT_RECONCILIATION_STORE_UNAVAILABLE', 503);
      }
      const batch = (Array.isArray(data) ? data : []) as T[];
      collected.push(...batch);
      if (batch.length < RECONCILIATION_PAGE_SIZE) {
        break;
      }
      offset += RECONCILIATION_PAGE_SIZE;
      if (offset >= MAX_TENANT_SCAN_ROWS) {
        truncated = true;
      }
    }
    return collected;
  };

  const [identities, members, clients, users, provisions, dossiers] = await Promise.all([
    queryTable<IdentityRow>('taxguard_identities', 'uid, tenant_id, user_data', 'uid', 'uid'),
    queryTable<MemberRow>('taxguard_members', 'tenant_id, uid, role, status, client_id', 'uid', 'uid'),
    queryTable<ClientRow>('taxguard_clients', 'tenant_id, client_id, owner_uid, name, email, status', 'client_id', 'owner_uid'),
    queryTable<UserRow>('taxguard_users', 'id, tenant_id, email, supabase_uid', 'id', 'id'),
    queryTable<ProvisionRow>('taxguard_registration_provisions', 'provision_id, tenant_id, user_id, client_id, state', 'provision_id', 'user_id'),
    queryTable<DossierRow>('taxguard_onboarding_dossiers', 'dossier_id, tenant_id, client_id, user_id, status', 'dossier_id', 'user_id'),
  ]);

  return { identities, members, clients, users, provisions, dossiers, truncated };
}

interface AnalyzedAccount {
  uid: string;
  clientId: string | null;
  email: string;
  name: string;
  onboardingStatus: string;
  classification: ReconciliationClassification;
  missingArtifacts: string[];
  conflictReasons: string[];
  unprovisionedInput?: UnprovisionedVerifiedAccountInput;
}

function analyzeTenantAccounts(
  tenantId: string,
  state: Awaited<ReturnType<typeof fetchTenantState>>,
  unprovisionedInputs: UnprovisionedVerifiedAccountInput[],
  uidFilter?: string[]
): AnalyzedAccount[] {
  const identityByUid = new Map<string, IdentityRow>();
  const emailToUids = new Map<string, Set<string>>();

  for (const row of state.identities) {
    identityByUid.set(row.uid, row);
    const email = normalizeEmail(row.user_data?.email);
    if (email) {
      const set = emailToUids.get(email) ?? new Set<string>();
      set.add(row.uid);
      emailToUids.set(email, set);
    }
  }

  const memberByUid = new Map<string, MemberRow>();
  for (const row of state.members) memberByUid.set(row.uid, row);

  const clientByOwner = new Map<string, ClientRow[]>();
  for (const row of state.clients) {
    const list = clientByOwner.get(row.owner_uid) ?? [];
    list.push(row);
    clientByOwner.set(row.owner_uid, list);
  }

  const userByUid = new Map<string, UserRow>();
  for (const row of state.users) {
    userByUid.set(row.id, row);
    if (row.supabase_uid) userByUid.set(row.supabase_uid, row);
  }

  const provisionByUid = new Map<string, ProvisionRow>();
  for (const row of state.provisions) provisionByUid.set(row.user_id, row);

  const dossierByClientId = new Map<string, DossierRow>();
  for (const row of state.dossiers) dossierByClientId.set(row.client_id, row);

  const unprovisionedMap = new Map<string, UnprovisionedVerifiedAccountInput>();
  for (const input of unprovisionedInputs) {
    unprovisionedMap.set(input.uid, input);
  }

  const allUids = new Set<string>();
  for (const uid of identityByUid.keys()) allUids.add(uid);
  for (const uid of memberByUid.keys()) allUids.add(uid);
  for (const uid of clientByOwner.keys()) allUids.add(uid);
  for (const uid of unprovisionedMap.keys()) allUids.add(uid);

  const orderedUids = Array.from(allUids)
    .filter((uid) => !uidFilter || uidFilter.length === 0 || uidFilter.includes(uid) || unprovisionedMap.has(uid))
    .sort();

  const analyzed: AnalyzedAccount[] = [];

  for (const uid of orderedUids) {
    const identity = identityByUid.get(uid);
    const member = memberByUid.get(uid);
    const ownedClients = clientByOwner.get(uid) ?? [];
    const userRow = userByUid.get(uid);
    const provisionRow = provisionByUid.get(uid);
    const unprov = unprovisionedMap.get(uid);

    // Unprovisioned verified Auth account supplied by admin
    if (!identity && !member && ownedClients.length === 0 && unprov) {
      const conflicts: string[] = [];
      if (!unprov.emailVerified) {
        conflicts.push('EMAIL_NOT_VERIFIED');
      }
      const existingEmailOwners = emailToUids.get(unprov.email);
      if (existingEmailOwners && Array.from(existingEmailOwners).some((owner) => owner !== uid)) {
        conflicts.push('EMAIL_OWNED_BY_DIFFERENT_UID');
      }
      if (userRow && normalizeEmail(userRow.email) !== unprov.email) {
        conflicts.push('EXISTING_USER_EMAIL_MISMATCH');
      }
      analyzed.push({
        uid,
        clientId: null,
        email: unprov.email,
        name: unprov.name,
        onboardingStatus: 'NOT_STARTED',
        classification: conflicts.length > 0 ? 'CONFLICT_MANUAL_REVIEW_REQUIRED' : 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH',
        missingArtifacts: conflicts.length > 0
          ? []
          : ['taxguard_identities', 'taxguard_members', 'taxguard_clients', 'taxguard_users', 'taxguard_registration_provisions', 'taxguard_onboarding_dossiers'],
        conflictReasons: conflicts,
        unprovisionedInput: unprov,
      });
      continue;
    }

    const conflicts: string[] = [];
    if (ownedClients.length > 1) {
      conflicts.push('DUPLICATE_CLIENT_OWNERSHIP_ROWS');
    }
    const clientRow = ownedClients[0];

    const role = member?.role || String(identity?.user_data?.role || '');
    const isClientRole = role === 'client' || role === 'prospective_client';

    // Staff account consistency check (never auto-mutate staff roles or memberships)
    if (!isClientRole) {
      if (!identity || !member) {
        conflicts.push('PARTIAL_STAFF_IDENTITY_OR_MEMBERSHIP');
      } else if (
        identity.tenant_id !== tenantId ||
        member.tenant_id !== tenantId ||
        String(identity.user_data?.role || '') !== member.role
      ) {
        conflicts.push('STAFF_ROLE_OR_TENANT_MISMATCH');
      }
      analyzed.push({
        uid,
        clientId: null,
        email: normalizeEmail(identity?.user_data?.email),
        name: String(identity?.user_data?.name || ''),
        onboardingStatus: 'N/A',
        classification: conflicts.length > 0 ? 'CONFLICT_MANUAL_REVIEW_REQUIRED' : 'CONSISTENT',
        missingArtifacts: [],
        conflictReasons: conflicts,
      });
      continue;
    }

    // Client account invariant verification
    if (!identity || !member || !clientRow) {
      conflicts.push('INCOMPLETE_CORE_IDENTITY_TRIPLE');
    } else {
      const idEmail = normalizeEmail(identity.user_data?.email);
      const clientEmail = normalizeEmail(clientRow.email);
      const idClientId = String(identity.user_data?.clientId || '');
      const memberClientId = String(member.client_id || '');
      const clientClientId = String(clientRow.client_id || '');

      if (identity.tenant_id !== tenantId || member.tenant_id !== tenantId || clientRow.tenant_id !== tenantId) {
        conflicts.push('TENANT_MISMATCH');
      }
      if (!CLIENT_ID_RE.test(clientClientId) || /^0+$/.test(clientClientId)) {
        conflicts.push('INVALID_CLIENT_ID_FORMAT');
      }
      if (idClientId !== clientClientId || memberClientId !== clientClientId) {
        conflicts.push('CLIENT_ID_MISMATCH_ACROSS_TABLES');
      }
      if (!idEmail || idEmail !== clientEmail) {
        conflicts.push('EMAIL_MISMATCH_ACROSS_TABLES');
      }
      const owners = emailToUids.get(idEmail);
      if (owners && owners.size > 1) {
        conflicts.push('DUPLICATE_EMAIL_ACROSS_UIDS');
      }
      if (provisionRow && provisionRow.client_id !== clientClientId) {
        conflicts.push('PROVISION_CLIENT_ID_MISMATCH');
      }
      if (userRow && normalizeEmail(userRow.email) !== idEmail) {
        conflicts.push('USER_EMAIL_MISMATCH');
      }
    }

    if (conflicts.length > 0) {
      analyzed.push({
        uid,
        clientId: clientRow?.client_id ?? member?.client_id ?? null,
        email: normalizeEmail(identity?.user_data?.email || clientRow?.email),
        name: String(identity?.user_data?.name || clientRow?.name || ''),
        onboardingStatus: String(identity?.user_data?.onboardingStatus || 'NOT_STARTED'),
        classification: 'CONFLICT_MANUAL_REVIEW_REQUIRED',
        missingArtifacts: [],
        conflictReasons: conflicts,
      });
      continue;
    }

    const clientId = clientRow!.client_id;
    const missingArtifacts: string[] = [];
    if (!userRow) missingArtifacts.push('taxguard_users');
    if (!provisionRow) missingArtifacts.push('taxguard_registration_provisions');
    if (!dossierByClientId.has(clientId)) missingArtifacts.push('taxguard_onboarding_dossiers');

    analyzed.push({
      uid,
      clientId,
      email: normalizeEmail(identity!.user_data?.email),
      name: String(identity!.user_data?.name || clientRow!.name),
      onboardingStatus: String(identity!.user_data?.onboardingStatus || 'NOT_STARTED'),
      classification: missingArtifacts.length > 0 ? 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER' : 'CONSISTENT',
      missingArtifacts,
      conflictReasons: [],
    });
  }

  return analyzed;
}

async function writeReconciliationAudit(
  client: SupabaseClient,
  params: {
    tenantId: string;
    actorUid: string;
    actorRole: string;
    action: 'ADMIN_ACCOUNT_RECONCILIATION_PREVIEW' | 'ADMIN_ACCOUNT_RECONCILIATION_EXECUTED';
    metadata: Record<string, unknown>;
    required: boolean;
  }
): Promise<boolean> {
  // MR12-008: Inspect Supabase insert error explicitly and fail closed on critical execution mutations.
  try {
    const res = await client.from('taxguard_audit_log').insert({
      tenant_id: params.tenantId,
      action: params.action,
      actor_uid: params.actorUid,
      actor_role: params.actorRole,
      metadata: params.metadata,
      ip_address: 'withheld',
    });
    if (res?.error) {
      if (params.required) {
        throw new AuthorityError('ACCOUNT_RECONCILIATION_AUDIT_FAILED', 503);
      }
      return false;
    }
    return true;
  } catch (err) {
    if (err instanceof AuthorityError) {
      throw err;
    }
    if (params.required) {
      throw new AuthorityError('ACCOUNT_RECONCILIATION_AUDIT_FAILED', 503);
    }
    return false;
  }
}

/**
 * Read-only reconciliation preview. Performs zero database writes except an audit log entry.
 */
export async function previewAccountReconciliation(
  client: SupabaseClient,
  request: ReconciliationRequest
): Promise<ReconciliationSummary> {
  safeId(request.tenantId);
  safeId(request.actorUid);
  const uidFilter = validateAccountUids(request.accountUids);
  const unprovisioned = validateUnprovisionedInputs(request.unprovisionedVerifiedAccounts);

  const state = await fetchTenantState(client, request.tenantId, uidFilter);
  const analyzed = analyzeTenantAccounts(request.tenantId, state, unprovisioned, uidFilter);

  const items: SanitizedAccountReconciliationItem[] = analyzed.map((entry) => ({
    uid: entry.uid,
    clientId: entry.clientId,
    classification: entry.classification,
    missingArtifacts: entry.missingArtifacts,
    conflictReasons: entry.conflictReasons,
    actionTaken: entry.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED' ? 'SKIPPED_CONFLICT' : 'NONE',
  }));

  const auditPersisted = await writeReconciliationAudit(client, {
    tenantId: request.tenantId,
    actorUid: request.actorUid,
    actorRole: request.actorRole,
    action: 'ADMIN_ACCOUNT_RECONCILIATION_PREVIEW',
    metadata: {
      inspectedCount: items.length,
      repairableCount: items.filter(
        (i) =>
          i.classification === 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER' ||
          i.classification === 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH'
      ).length,
      conflictCount: items.filter((i) => i.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED').length,
      truncated: state.truncated,
    },
    required: false,
  });

  const summary: ReconciliationSummary = {
    mode: 'PREVIEW',
    tenantId: request.tenantId,
    inspectedCount: items.length,
    consistentCount: items.filter((i) => i.classification === 'CONSISTENT').length,
    repairableCount: items.filter(
      (i) =>
        i.classification === 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER' ||
        i.classification === 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH'
    ).length,
    conflictCount: items.filter((i) => i.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED').length,
    repairedCount: 0,
    items,
    checkedAt: new Date().toISOString(),
    auditPersisted,
    truncated: state.truncated,
  };

  return summary;
}

/**
 * Idempotent, conflict-refusing administrator account reconciliation execution.
 * Never merges conflicting identities, never deletes auth accounts, never alters existing client IDs.
 */
export async function executeAccountReconciliation(
  client: SupabaseClient,
  request: ReconciliationRequest
): Promise<ReconciliationSummary> {
  safeId(request.tenantId);
  safeId(request.actorUid);
  const reason = validateReason(request.reason);
  const uidFilter = validateAccountUids(request.accountUids);
  const unprovisioned = validateUnprovisionedInputs(request.unprovisionedVerifiedAccounts);

  const state = await fetchTenantState(client, request.tenantId, uidFilter);
  const analyzed = analyzeTenantAccounts(request.tenantId, state, unprovisioned, uidFilter);

  const items: SanitizedAccountReconciliationItem[] = [];
  let repairedCount = 0;

  for (const entry of analyzed) {
    if (entry.classification === 'CONSISTENT') {
      items.push({
        uid: entry.uid,
        clientId: entry.clientId,
        classification: entry.classification,
        missingArtifacts: [],
        conflictReasons: [],
        actionTaken: 'NONE',
      });
      continue;
    }

    if (entry.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED') {
      items.push({
        uid: entry.uid,
        clientId: entry.clientId,
        classification: entry.classification,
        missingArtifacts: [],
        conflictReasons: entry.conflictReasons,
        actionTaken: 'SKIPPED_CONFLICT',
      });
      continue;
    }

    if (entry.classification === 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH' && entry.unprovisionedInput) {
      const rpcRes = await client.rpc('taxguard_register_client_with_onboarding', {
        p_tenant: request.tenantId,
        p_uid: entry.unprovisionedInput.uid,
        p_email: entry.unprovisionedInput.email,
        p_name: entry.unprovisionedInput.name,
      });

      if (rpcRes.error || !rpcRes.data?.clientId) {
        items.push({
          uid: entry.uid,
          clientId: null,
          classification: 'CONFLICT_MANUAL_REVIEW_REQUIRED',
          missingArtifacts: entry.missingArtifacts,
          conflictReasons: [rpcRes.error?.message || 'RPC_PROVISIONING_REFUSED'],
          actionTaken: 'SKIPPED_CONFLICT',
        });
        continue;
      }

      const allocatedClientId = String(rpcRes.data.clientId);
      await backfillSecondaryClientArtifacts(client, {
        tenantId: request.tenantId,
        uid: entry.unprovisionedInput.uid,
        clientId: allocatedClientId,
        email: entry.unprovisionedInput.email,
        name: entry.unprovisionedInput.name,
        onboardingStatus: 'NOT_STARTED',
        missingArtifacts: ['taxguard_users', 'taxguard_registration_provisions', 'taxguard_onboarding_dossiers'],
      });

      repairedCount += 1;
      items.push({
        uid: entry.uid,
        clientId: allocatedClientId,
        classification: entry.classification,
        missingArtifacts: [],
        conflictReasons: [],
        actionTaken: 'PROVISIONED_CLIENT',
      });
      continue;
    }

    if (entry.classification === 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER' && entry.clientId) {
      await backfillSecondaryClientArtifacts(client, {
        tenantId: request.tenantId,
        uid: entry.uid,
        clientId: entry.clientId,
        email: entry.email,
        name: entry.name,
        onboardingStatus: entry.onboardingStatus,
        missingArtifacts: entry.missingArtifacts,
      });

      repairedCount += 1;
      items.push({
        uid: entry.uid,
        clientId: entry.clientId,
        classification: entry.classification,
        missingArtifacts: [],
        conflictReasons: [],
        actionTaken: 'REPAIRED_ARTIFACTS',
      });
    }
  }

  const auditPersisted = await writeReconciliationAudit(client, {
    tenantId: request.tenantId,
    actorUid: request.actorUid,
    actorRole: request.actorRole,
    action: 'ADMIN_ACCOUNT_RECONCILIATION_EXECUTED',
    metadata: {
      reasonHash: crypto.createHash('sha256').update(reason).digest('hex').slice(0, 16),
      inspectedCount: items.length,
      repairedCount,
      conflictCount: items.filter((i) => i.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED').length,
      truncated: state.truncated,
    },
    required: true,
  });

  const summary: ReconciliationSummary = {
    mode: 'EXECUTE',
    tenantId: request.tenantId,
    inspectedCount: items.length,
    consistentCount: items.filter((i) => i.classification === 'CONSISTENT').length,
    repairableCount: items.filter(
      (i) =>
        i.classification === 'REPAIRABLE_MISSING_PROVISION_OR_DOSSIER' ||
        i.classification === 'REPAIRABLE_UNPROVISIONED_CLIENT_AUTH'
    ).length,
    conflictCount: items.filter((i) => i.classification === 'CONFLICT_MANUAL_REVIEW_REQUIRED').length,
    repairedCount,
    items,
    checkedAt: new Date().toISOString(),
    auditPersisted,
    truncated: state.truncated,
  };

  return summary;
}

async function backfillSecondaryClientArtifacts(
  client: SupabaseClient,
  params: {
    tenantId: string;
    uid: string;
    clientId: string;
    email: string;
    name: string;
    onboardingStatus: string;
    missingArtifacts: string[];
  }
): Promise<void> {
  if (params.missingArtifacts.includes('taxguard_users')) {
    const { error } = await client.from('taxguard_users').upsert(
      {
        id: params.uid,
        tenant_id: params.tenantId,
        email: params.email,
        name: params.name,
        role: 'client',
        status: 'active',
        mfa_enabled: false,
        supabase_uid: params.uid,
      },
      { onConflict: 'id', ignoreDuplicates: true }
    );
    if (error) {
      throw new AuthorityError('ACCOUNT_RECONCILIATION_WRITE_FAILED', 503);
    }
  }

  let dossierId: string | null = null;
  if (params.missingArtifacts.includes('taxguard_onboarding_dossiers')) {
    dossierId = `dos_rec_${crypto.randomUUID()}`;
    const normalizedStatus = params.onboardingStatus.toUpperCase();
    const dossierStatus =
      normalizedStatus === 'COMPLETED' || normalizedStatus === 'APPROVED'
        ? 'APPROVED'
        : normalizedStatus === 'SUBMITTED'
          ? 'SUBMITTED'
          : 'IN_PROGRESS';

    const { error } = await client.from('taxguard_onboarding_dossiers').upsert(
      {
        dossier_id: dossierId,
        tenant_id: params.tenantId,
        client_id: params.clientId,
        user_id: params.uid,
        current_step: dossierStatus === 'APPROVED' ? 5 : 1,
        steps_data: { reconciled: true },
        irc_7216_consent: dossierStatus === 'APPROVED',
        engagement_signed: dossierStatus === 'APPROVED',
        status: dossierStatus,
      },
      { onConflict: 'tenant_id,client_id', ignoreDuplicates: true }
    );
    if (error) {
      throw new AuthorityError('ACCOUNT_RECONCILIATION_WRITE_FAILED', 503);
    }
  }

  if (params.missingArtifacts.includes('taxguard_registration_provisions')) {
    const provisionId = `prov_rec_${crypto.randomUUID()}`;
    const { error } = await client.from('taxguard_registration_provisions').upsert(
      {
        provision_id: provisionId,
        tenant_id: params.tenantId,
        user_id: params.uid,
        email: params.email,
        client_id: params.clientId,
        dossier_id: dossierId,
        state: 'COMPLETED',
        email_verified: true,
        email_dispatch_status: 'SENT',
        consent_version: 'v2026.1',
      },
      { onConflict: 'user_id', ignoreDuplicates: true }
    );
    if (error) {
      throw new AuthorityError('ACCOUNT_RECONCILIATION_WRITE_FAILED', 503);
    }
  }
}
