import { describe, expect, it } from 'vitest';
import express from 'express';
import { createSession } from '../server/auth';
import { centsOf } from '../components/workspace/CaseFollowUpPanel';
import { globalPracticeAnalyticsService } from '../server/taxguard/operations/practiceAnalytics.service';
import { globalPracticeTaskService } from '../server/taxguard/operations/practiceTask.service';
import { db as inMemoryDb } from '../server/db';
import { stageTwoThreeRouter } from '../server/routes/stage-two-three.routes';
import { createCasesRouter } from '../server/routes/cases.routes';

// Repairs of the Antigravity copy (pull request 132) that this version did not have yet. Its tests, taken over unchanged.
describe('repairs taken over from pull request 132', () => {
  it('AG-D015: CaseFollowUpPanel centsOf rejects malformed commas and unsafe values', () => {
    expect(centsOf('')).toBeNull();
    expect(centsOf('   ')).toBeNull();
    expect(centsOf('0')).toBe(0);
    expect(centsOf('1234.50')).toBe(123450);
    expect(centsOf('1,234.50')).toBe(123450);
    expect(centsOf('12,345,678.9')).toBe(1234567890);
    expect(centsOf('1,2,3')).toBeUndefined();
    expect(centsOf('12,34.50')).toBeUndefined();
    expect(centsOf('1,000,000,000,000')).toBeUndefined();
    expect(centsOf('12.345')).toBeUndefined();
    expect(centsOf('-5.00')).toBeUndefined();
    expect(centsOf('abc')).toBeUndefined();
  });

  it('AG-D016: cases.routes rejects float, NaN, and unsafe integer query params', async () => {
    let seenArgs: any = null;
    const app = express();
    app.use('/api/cases', createCasesRouter({
      authenticate: (req, _res, next) => {
        (req as any).user = { id: 'u1', tenantId: 't1', role: 'admin', status: 'active' };
        next();
      },
      store: () => ({
        queue: async (_t: string, _u: string, q: any) => {
          seenArgs = q;
          return { items: [] };
        },
      } as any),
    }));
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => s.once('listening', r));
    const port = (s.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/cases?stage=2.5&taxYear=99999999999999999999&limit=50`);
      expect(res.status).toBe(200);
      expect(seenArgs.stage).toBeUndefined();
      expect(seenArgs.taxYear).toBeUndefined();
      expect(seenArgs.limit).toBe(50);
    } finally {
      await new Promise<void>((r) => s.close(() => r()));
    }
  });

  it('AG-D018: stage-two-three /accountant/review-action rejects invalid expectedVersion with 400', async () => {
    const adminId = 'usr_ag4_stage2_admin';
    inMemoryDb.users.set(adminId, {
      id: adminId,
      email: 'ag4-admin@example.test',
      name: 'AG4 Admin',
      role: 'admin',
      tenantId: 'tenant_destria_default',
      status: 'active',
    } as any);
    const adminToken = createSession(adminId, 'admin', true);
    const app = express();
    app.use(express.json());
    app.use('/api', stageTwoThreeRouter);
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => s.once('listening', r));
    const port = (s.address() as { port: number }).port;
    try {
      for (const expectedVersion of [-1, 1.5, 'abc', null, '2.5']) {
        const res = await fetch(`http://127.0.0.1:${port}/api/accountant/review-action`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ documentId: 'doc_any', expectedVersion, action: 'APPROVE' }),
        });
        expect(res.status).toBe(400);
        expect((await res.json()).code).toBe('INVALID_EXPECTED_VERSION');
      }
    } finally {
      inMemoryDb.users.delete(adminId);
      await new Promise<void>((r) => s.close(() => r()));
    }
  });

  it('AG-D019: PracticeAnalyticsService isolates clients by tenantId', () => {
    const foreignId = 'usr_ag4_foreign_tenant_client';
    inMemoryDb.users.set(foreignId, {
      id: foreignId,
      email: 'foreign@other-tenant.test',
      name: 'Foreign Secret Client',
      role: 'client',
      tenantId: 'tenant_other_secret',
      clientId: 'cli_foreign_secret',
      onboardingStatus: 'COMPLETED',
    } as any);
    try {
      const analytics = globalPracticeAnalyticsService.getPracticeAnalytics('tenant_destria_default');
      const expectedLocalClients = Array.from(inMemoryDb.users.values()).filter(
        (u) => u.role === 'client' && u.tenantId === 'tenant_destria_default',
      ).length;
      expect(analytics.activeClientsCount).toBe(expectedLocalClients);

      const cmd = globalPracticeAnalyticsService.getCaseCommandCenter('tenant_destria_default', 'cli_foreign_secret');
      expect(cmd.clientName).not.toBe('Foreign Secret Client');
      expect(globalPracticeTaskService.queryTasks({ tenantId: 'tenant_destria_default', limit: Number.MAX_SAFE_INTEGER }).tasks).toBeDefined();
    } finally {
      inMemoryDb.users.delete(foreignId);
    }
  });

  it('still counts the clients of the practice itself, also those that name no practice', () => {
    const own = (process.env.TAXGUARD_TENANT_ID || '').trim() || 'tenantA', clients = [...inMemoryDb.users.values()].filter(u => u.role === 'client' && !u.tenantId);
    expect(clients.length).toBeGreaterThan(0); expect(globalPracticeAnalyticsService.getPracticeAnalytics(own).activeClientsCount).toBe(clients.length);
    expect(globalPracticeAnalyticsService.getPracticeAnalytics('another-practice').activeClientsCount).toBe(0);
  });
});
