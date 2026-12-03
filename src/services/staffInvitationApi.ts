export class StaffInvitationFlowError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export interface StaffInvitationDetails {
  id: string;
  email: string;
  legalFirstName: string;
  legalLastName: string;
  role: string;
  status: string;
}

export interface StaffInvitationApi {
  authenticate: (mode: 'signin' | 'signup', email: string, password: string) => Promise<{ emailVerificationRequired?: boolean }>;
  lookup: (token: string) => Promise<StaffInvitationDetails>;
  mfaState: () => Promise<{ kind: 'ready' | 'enroll' | 'challenge'; factorId?: string }>;
  challenge: (factorId: string, code: string) => Promise<void>;
  accept: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export function createStaffInvitationApi(): StaffInvitationApi {
  return {
    async authenticate(mode, email, password) {
      const res = await fetch('/api/staff-access/invitation-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new StaffInvitationFlowError(body?.error || 'Authentication failed.');
      return body;
    },
    async lookup(token) {
      const res = await fetch(`/api/staff-access/invitations/lookup?token=${encodeURIComponent(token)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new StaffInvitationFlowError(body?.error || 'Invitation could not be verified.');
      return body;
    },
    async mfaState() {
      return { kind: 'enroll' };
    },
    async challenge(_factorId, _code) {
      throw new StaffInvitationFlowError('MFA challenge requires a configured identity provider.');
    },
    async accept(token) {
      const res = await fetch('/api/staff-access/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new StaffInvitationFlowError(body?.error || 'Invitation acceptance failed.');
      }
    },
    async signOut() {
      return;
    },
  };
}
