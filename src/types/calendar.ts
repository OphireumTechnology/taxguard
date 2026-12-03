export type AppointmentTypeCode =
  | 'INITIAL_CONSULTATION'
  | 'TAX_PLANNING'
  | 'DOCUMENT_REVIEW'
  | 'RETURN_REVIEW'
  | 'BOOKKEEPING_REVIEW'
  | 'IRS_NOTICE'
  | 'GENERAL'
  | string;

export interface AvailableTimeSlot {
  id?: string;
  date: string;
  startTime: string;
  endTime: string;
  startIso?: string;
  endIso?: string;
  timezone?: string;
  advisorId?: string;
  advisorName?: string;
  available?: boolean;
  [key: string]: any;
}

export interface CalendarConnection {
  id: string;
  provider: string;
  email?: string;
  status: string;
  connectedAt?: string;
  [key: string]: any;
}
