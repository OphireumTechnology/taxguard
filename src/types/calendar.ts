export type AppointmentTypeCode =
  | 'new_client_consultation'
  | 'founder_consultation'
  | 'individual_tax_consultation'
  | 'business_tax_consultation'
  | 'tax_planning_session'
  | 'bookkeeping_consultation'
  | 'payroll_consultation'
  | 'irs_notice_consultation'
  | 'accounting_software_setup'
  | 'document_review'
  | 'return_review'
  | 'follow_up_meeting'
  | 'internal_staff_meeting'
  | 'TAX_CONSULTATION'
  | 'TAX_PLANNING'
  | 'BUSINESS_ADVISORY'
  | 'IRS_NOTICE_REVIEW'
  | 'ONBOARDING_CALL';

export interface AvailableTimeSlot {
  id?: string;
  slotKey: string;
  staffId: string;
  staffName: string;
  startUtc: string;
  endUtc: string;
  clientLocalDisplay: string;
  startIso?: string;
  endIso?: string;
  advisorName?: string;
  available?: boolean;
}

export interface CalendarConnection {
  id: string;
  provider: 'google' | 'microsoft' | 'internal' | string;
  email?: string;
  connected: boolean;
  isActive?: boolean;
  lastSyncedAt?: string;
}
