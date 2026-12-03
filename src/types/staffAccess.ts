export type StaffMembershipAction =
  | 'suspend'
  | 'reactivate'
  | 'revoke'
  | 'change_role'
  | 'reset_mfa'
  | string;

export interface StaffMemberRecord {
  uid: string;
  id?: string;
  email: string;
  name?: string;
  legalFirstName?: string;
  legalLastName?: string;
  role: string;
  status: string;
  mfaEnrolled?: boolean;
  mfaEnabled?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface StaffInvitationRecord {
  id: string;
  email: string;
  name?: string;
  legalFirstName?: string;
  legalLastName?: string;
  role: string;
  status: string;
  invitedBy?: string;
  expiresAt?: string;
  createdAt?: string;
  [key: string]: any;
}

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
  name?: string;
  legalFirstName?: string;
  legalLastName?: string;
  role: StaffInvitationRole;
  note?: string;
  [key: string]: any;
}

export interface StaffInvitationIssueResult {
  success?: boolean;
  invitation?: StaffInvitationRecord;
  inviteUrl?: string;
  token?: string;
  error?: string;
  [key: string]: any;
}
