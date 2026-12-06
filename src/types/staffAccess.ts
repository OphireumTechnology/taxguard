export interface StaffInvitationIssueInput {
  email: string;
  legalFirstName: string;
  legalLastName: string;
  role: string;
  name?: string;
  department?: string;
}

export interface StaffInvitationIssueResult {
  id: string;
  token: string;
  invitationId?: string;
  email?: string;
  role?: string;
  expiresAt: string;
  delivery: string;
}

export interface StaffInvitationRecord {
  id: string;
  email: string;
  legalFirstName: string;
  legalLastName: string;
  name?: string;
  role: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired' | string;
  createdAt: string;
  expiresAt: string;
  invitedBy: string;
  statusChangedAt?: string;
  actions: Record<string, boolean>;
}

export interface StaffMemberRecord {
  uid: string;
  id: string;
  email: string;
  name: string;
  role: string;
  status: 'pending_approval' | 'active' | 'suspended' | 'disabled' | 'deactivated' | 'pending_mfa' | string;
  mfaEnabled: boolean;
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  statusChangedAt?: string;
  mfaReenrollmentRequired?: boolean;
  lastActiveAt?: string;
  actions: Record<string, boolean>;
}

export type StaffMembershipAction =
  | 'approve'
  | 'activate'
  | 'suspend'
  | 'deactivate'
  | 'reactivate'
  | 'disable'
  | 'revoke_sessions'
  | 'update_role';
