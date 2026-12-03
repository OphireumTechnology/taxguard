export interface StaffRecoveryQuery {
  status?: string;
  category?: string;
  search?: string;
  limit?: number;
  cursor?: string;
  [key: string]: any;
}
