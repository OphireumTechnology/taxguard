export type StaffInvitationRole =
  | 'accountant'
  | 'reviewer'
  | 'senior_reviewer'
  | 'bookkeeper'
  | 'practice_manager'
  | 'operations'
  | 'admin';

export interface StaffInvitationIssueInput {
  email: string;
  role: StaffInvitationRole;
  legalFirstName: string;
  legalLastName: string;
  fullName?: string;
  title?: string;
  [key: string]: any;
}

export interface StaffInvitationIssueResult {
  id: string;
  token: string;
  expiresAt: string;
  delivery: 'administrator_handoff' | string;
  success?: boolean;
  invitation?: StaffInvitationRecord;
  error?: string;
}

export interface StaffInvitationRecord {
  id: string;
  email: string;
  role: string;
  legalFirstName: string;
  legalLastName: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedBy?: string;
  createdAt: string;
  expiresAt?: string;
  actions: Record<string, boolean>;
  [key: string]: any;
}

export interface StaffMemberRecord {
  uid: string;
  id?: string;
  email: string;
  name: string;
  role: string;
  status: 'pending_approval' | 'active' | 'suspended' | 'disabled' | 'deactivated';
  mfaEnabled?: boolean;
  mfaReenrollmentRequired?: boolean;
  approvedBy?: string | null;
  approvedAt?: string | null;
  statusChangedAt?: string | null;
  lastLoginAt?: string;
  createdAt?: string;
  actions: Record<string, boolean>;
  [key: string]: any;
}

export type StaffMembershipAction =
  | 'activate'
  | 'suspend'
  | 'disable'
  | 'deactivate'
  | 'reactivate'
  | 'reinstate'
  | 'update_role';
