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
  | 'virtual'
  | 'phone'
  | 'in_office'
  | 'consultation'
  | 'review';

export interface AvailableTimeSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  label?: string;
  available: boolean;
  accountantId?: string;
  [key: string]: any;
}

export interface CalendarConnection {
  id: string;
  provider: string;
  email?: string;
  status: 'connected' | 'disconnected';
  lastSyncedAt?: string;
  [key: string]: any;
}
