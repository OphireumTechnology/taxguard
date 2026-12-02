export const SESSION_REVOCATION_REASONS = [
  'security_incident',
  'lost_or_stolen_device',
  'offboarding',
  'role_change',
  'administrative_review',
] as const;

export type SessionRevocationReason = (typeof SESSION_REVOCATION_REASONS)[number];

export interface DurableSessionRecord {
  sessionId: string;
  id?: string;
  userId?: string;
  email?: string;
  role?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
  authenticatedAt: string;
  expiresAt: string;
  assuranceLevel: 'aal1' | 'aal2';
  current: boolean;
  revokedAt?: string | null;
  revocationReason?: SessionRevocationReason | string | null;
  [key: string]: any;
}
