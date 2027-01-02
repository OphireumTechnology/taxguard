/** Browser client for /api/stage-one (durable Stage 01 onboarding). The server derives every requirement. */
import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export class OnboardingRequestError extends Error {
  constructor(public readonly status: number, public readonly code?: string) { super(code || 'ONBOARDING_REQUEST_FAILED'); }
}
export type OnboardingStatus = 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED';
export interface OnboardingRequirements { profile: boolean; tin: boolean; address: boolean; representative: boolean; identityDocument: boolean; consentAvailable: boolean }
export interface OnboardingView {
  clientId: string; status: OnboardingStatus; revision: number; taxpayerType: 'individual' | 'entity' | null; legalName: string | null;
  address: { street: string | null; city: string | null; state: string | null; postalCode: string | null };
  representative: { fullName: string; title: string } | null; tinType: 'SSN' | 'ITIN' | 'EIN' | null; tinMasked: string | null;
  consentVersion: string | null; consentSigner: string | null; consentAt: string | null; submittedAt: string | null; decidedAt: string | null;
  clientReason: string | null; requirements: OnboardingRequirements; consent: { version: string; text: string } | null;
  // Staff view only.
  ownerUid?: string; decidedBy?: string | null; internalNote?: string | null; duplicateDecision?: string | null; possibleDuplicates?: string[]; consentTextSha256?: string | null;
}
export interface OnboardingFields {
  taxpayerType?: string; legalName?: string; street?: string; city?: string; state?: string; postalCode?: string; repName?: string; repTitle?: string; tinType?: string; tinLast4?: string;
}
export interface OnboardingQueueItem { clientId: string; legalName: string | null; submittedAt: string; revision: number; possibleDuplicates: number; identityDocument: boolean }

export type ProfileField = 'legalName' | 'address' | 'representative' | 'tin';
export type ProfileValue = Record<string, string | null>;
/** One correction to an approved record. Staff fields are present only in answers to staff. */
export interface ProfileChange {
  changeId: string; clientId: string; field: ProfileField; previous: ProfileValue; proposed: ProfileValue; reason: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  requestedAt: string; decidedAt: string | null; clientNote: string | null; version: number;
  legalName?: string | null; identityDocuments?: Array<{ documentId: string; version: number; fileName: string | null; uploadedAt: string }>;
}
export const PROFILE_FIELDS: Record<ProfileField, { label: string; parts: Record<string, string> }> = {
  legalName: { label: 'Legal name', parts: { legalName: 'Legal name' } },
  address: { label: 'Address', parts: { street: 'Street address', city: 'City', state: 'State', postalCode: 'ZIP code' } },
  representative: { label: 'Authorized representative', parts: { repName: 'Name', repTitle: 'Title' } },
  tin: { label: 'Identification number', parts: { tinType: 'Type', tinLast4: 'Last four digits' } },
};
export const profileValueText = (field: ProfileField, value: ProfileValue) =>
  field === 'tin' ? `${value.tinType ?? ''} ending in ${value.tinLast4 ?? ''}` : Object.keys(PROFILE_FIELDS[field].parts).map(k => value[k]).filter(Boolean).join(', ');

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, key?: string): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new OnboardingRequestError(401, 'AUTH_REQUIRED');
  const response = await fetch(apiEndpoint('/api/stage-one' + path), { method, cache: 'no-store', credentials: 'omit',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null);
  // A response for a previous session must never be applied to the current one.
  if (getStoredToken() !== token) throw new OnboardingRequestError(409, 'SESSION_CHANGED');
  if (!response.ok) throw new OnboardingRequestError(response.status, typeof data?.code === 'string' ? data.code : undefined);
  return data as T;
}
const c = (clientId: string) => '/clients/' + encodeURIComponent(clientId);
export const onboardingApi = {
  mine: () => request<OnboardingView>('GET', '/me'),
  save: (revision: number, fields: OnboardingFields) => request<OnboardingView>('POST', '/me', { revision, fields }),
  submit: (revision: number, consentVersion: string, signer: string) => request<OnboardingView>('POST', '/me/submit', { revision, consentVersion, signer }),
  queue: () => request<{ items: OnboardingQueueItem[] }>('GET', '/queue'),
  client: (clientId: string) => request<OnboardingView>('GET', c(clientId)),
  decide: (clientId: string, revision: number, decision: 'approve' | 'request_changes', input: { clientReason?: string; internalNote?: string; duplicateOverride?: boolean }) =>
    request<OnboardingView>('POST', c(clientId) + '/decision', { revision, decision, ...input }),
  changes: () => request<{ items: ProfileChange[] }>('GET', '/me/changes'),
  requestChange: (key: string, field: ProfileField, value: ProfileValue, reason: string) => request<ProfileChange>('POST', '/me/changes', { field, value, reason }, key),
  withdrawChange: (q: ProfileChange) => request<ProfileChange>('POST', `/me/changes/${encodeURIComponent(q.changeId)}/withdraw`, { version: q.version }),
  changeQueue: () => request<{ items: ProfileChange[] }>('GET', '/changes'),
  decideChange: (q: ProfileChange, decision: 'approve' | 'reject', input: { documentId?: string; clientNote?: string; internalNote?: string; duplicateOverride?: boolean }) =>
    request<ProfileChange>('POST', `/changes/${encodeURIComponent(q.changeId)}/decision`, { version: q.version, decision, ...input }),
};

const MESSAGES: Record<string, string> = {
  ONBOARDING_VERSION_CONFLICT: 'This onboarding record changed since it was loaded. Refresh and try again.',
  ONBOARDING_NOT_EDITABLE: 'This onboarding record is with the practice and cannot be edited now.',
  ONBOARDING_INCOMPLETE: 'Complete every section before submitting.',
  ONBOARDING_CONSENT_NOT_APPROVED: 'The consent wording is not approved for use yet, so onboarding cannot be submitted or approved.',
  ONBOARDING_FULL_TIN_REFUSED: 'Enter only the last four digits of the identification number.',
  ONBOARDING_INPUT_INVALID: 'Check the highlighted information and try again.',
  ONBOARDING_IDENTITY_DOCUMENT_REQUIRED: 'An identification document must be verified by the practice before approval.',
  ONBOARDING_DUPLICATE_REVIEW_REQUIRED: 'A possible duplicate client was found. Confirm the override and record a reason of at least 10 characters.',
  ONBOARDING_REASON_REQUIRED: 'Enter a reason for the client (at least 5 characters).',
  ONBOARDING_NOT_SUBMITTED: 'This onboarding record is not awaiting a decision.',
  PRACTICE_MANAGER_REQUIRED: 'Only a practice manager or administrator can decide onboarding.',
  ONBOARDING_STORE_UNAVAILABLE: 'Online onboarding is not available in this environment.',
  SESSION_CHANGED: 'Your session changed. Reload the page.',
  PROFILE_CHANGE_INPUT_INVALID: 'Fill in every field of the change and a reason of at least 10 characters.',
  PROFILE_CHANGE_NO_DIFFERENCE: 'The new value is the same as the recorded one.',
  PROFILE_CHANGE_ALREADY_OPEN: 'A change of this kind is already waiting for the practice. Withdraw it first.',
  PROFILE_CHANGE_ALREADY_DECIDED: 'This change is no longer waiting for a decision. Refresh the list.',
  PROFILE_CHANGE_VERSION_CONFLICT: 'This change was updated since it was loaded. Refresh the list.',
  PROFILE_CHANGE_RECORD_CHANGED: 'The recorded value changed after this request. The client has to ask again.',
  PROFILE_CHANGE_ONBOARDING_OPEN: 'Your onboarding is not approved yet. Edit it there instead.',
  PROFILE_CHANGE_NOT_FOUND: 'This change was not found.',
  ONBOARDING_SELF_DECISION: 'You cannot decide on your own record.',
};
export function onboardingMessage(error: unknown): string {
  if (error instanceof OnboardingRequestError && error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error instanceof OnboardingRequestError && (error.status === 403 || error.status === 404)) return 'You are not authorized for this onboarding record.';
  return 'The onboarding service did not confirm this action. Refresh and try again.';
}
