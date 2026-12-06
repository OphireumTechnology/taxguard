export interface StaffRecoveryQuery {
  status?:
    | ''
    | 'pending_approval'
    | 'approved'
    | 'rejected'
    | 'completed'
    | 'cancelled'
    | 'all'
    | 'pending'
    | string;
  limit?: number;
  cursor?: string;
  search?: string;
}
