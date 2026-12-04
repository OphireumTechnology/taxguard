import { describe, expect, it, vi } from 'vitest';
import { LiveWorkflowRepository } from '../server/taxguard/liveWorkflow.repository';

describe('live workflow durability boundary', () => {
  it('does not read or create process-local workflow records in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(LiveWorkflowRepository.getCase('synthetic-client', 2026)).rejects.toThrow('DURABLE_LIVE_WORKFLOW_STORE_REQUIRED');
      await expect(LiveWorkflowRepository.getOrCreateCase('synthetic-client', 2026, 'synthetic-actor', 'client')).rejects.toThrow('DURABLE_LIVE_WORKFLOW_STORE_REQUIRED');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
