export interface StaffInvitationIssueInput {
  email: string;
  legalFirstName: string;
  legalLastName: string;
  role: 'accountant' | 'reviewer' | 'senior_reviewer' | 'bookkeeper' | 'practice_manager' | 'operations' | 'admin';
}

export interface StaffInvitationIssueResult {
  id: string;
  token: string;
  delivery: 'administrator_handoff';
  expiresAt: string;
  [key: string]: any;
}

export type StaffMembershipAction = 'suspend' | 'deactivate' | 'reactivate';

export interface StaffInvitationRecord {
  id: string;
  email: string;
  legalFirstName: string;
  legalLastName: string;
  role: string;
  status: 'pending' | 'accepted' | 'revoked' | string;
  createdAt: string;
  expiresAt: string;
  invitedBy: string;
  actions: {
    revoke?: boolean;
    [key: string]: boolean | undefined;
  };
  [key: string]: any;
}

export interface StaffMemberRecord {
  uid: string;
  email: string;
  name: string;
  role: string;
  status: 'pending_approval' | 'active' | 'suspended' | 'disabled' | 'deactivated' | string;
  createdAt: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  statusChangedAt?: string | null;
  mfaReenrollmentRequired?: boolean;
  actions: {
    approve?: boolean;
    suspend?: boolean;
    deactivate?: boolean;
    reactivate?: boolean;
    [key: string]: boolean | undefined;
  };
  [key: string]: any;
}
