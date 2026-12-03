export const BLOCKED_STAGES: number[] = [];

export interface StageCapabilityInfo {
  stage: number;
  enabled: boolean;
  label: string;
  name: string;
  purpose: string;
  responsibility: string;
  evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED' | string;
  blockedReason?: string;
  clientGuidance: string;
  mode: 'live' | 'read_only' | 'staff_managed' | 'blocked';
  reason?: string;
}

export function stageCapability(stage: number): StageCapabilityInfo {
  const labels: Record<number, string> = {
    1: 'Onboard',
    2: 'Collect',
    3: 'Validate',
    4: 'Record',
    5: 'Reconcile',
    6: 'Review',
    7: 'Report',
    8: 'Plan',
    9: 'Prepare',
    10: 'Approve',
    11: 'Sign',
    12: 'File',
    13: 'Feedback',
    14: 'Resolve',
    15: 'Monitor',
    16: 'Archive',
    17: 'Renew',
    18: 'Repeat',
  };
  const name = labels[stage] || `Stage ${stage}`;
  const blocked = BLOCKED_STAGES.includes(stage);
  return {
    stage,
    enabled: !blocked,
    label: name,
    name,
    purpose: `Execute and verify Stage ${String(stage).padStart(2, '0')} (${name}) workflow deliverables.`,
    responsibility: stage <= 2 ? 'Client & Destria Advisory Team' : 'Destria CPA & Review Team',
    evidence: blocked ? 'BLOCKED' : stage <= 5 ? 'SYSTEM_VERIFIED' : 'HUMAN_ATTESTED',
    clientGuidance: 'Track real-time status updates and respond to any open advisor requests.',
    mode: stage <= 3 ? 'live' : 'staff_managed',
  };
}
