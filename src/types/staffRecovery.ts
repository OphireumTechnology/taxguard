export interface StaffRecoveryQuery {
  status?: '' | 'pending_approval' | 'approved' | 'completed' | 'cancelled';
  search?: string;
  limit?: number;
  cursor?: string;
  [key: string]: any;
}
