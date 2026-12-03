export type StageNumber =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18;

export const CANONICAL_STAGE_LABELS: Record<StageNumber, string> = {
  1: 'Onboard',
  2: 'Collect',
  3: 'Validate',
  4: 'Record',
  5: 'Analyze',
  6: 'Review Books',
  7: 'Adjust',
  8: 'Book-to-Tax',
  9: 'Prepare Return',
  10: 'Client Review',
  11: 'Authorize & Sign',
  12: 'E-File & Submit',
  13: 'IRS Feedback',
  14: 'Resolve Notices',
  15: 'Archive Vault',
  16: 'Monitor',
  17: 'Advise & Plan',
  18: 'Renew Engagement',
};
