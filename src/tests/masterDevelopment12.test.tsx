import React from 'react';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../server/supabase', async importOriginal => ({
  ...(await importOriginal<typeof import('../server/supabase')>()),
  isSupabaseServerConfigured: () => true,
}));

import { CANONICAL_AGENTS } from '../ai/registry';
import { DevelopmentControlCenterPanel } from '../components/admin/DevelopmentControlCenterPanel';
import { ADMIN_TABS } from '../components/admin/PracticeAdminWorkspace';
import { ALL_WORKFORCE_AGENT_SPECS } from '../server/ai/workforce/WorkforceDispatcher';
import { SPECIALIZED_AGENT_HANDLERS } from '../server/ai/workforce/dispatcher';
import { buildDevelopmentControlCenterSnapshot } from '../server/developmentControlCenter';
import { createProductionApp } from '../server/productionApp';
import { setSupabaseAdmin } from '../server/supabase';

const TENANT = 'tenant-master-12';
const CLIENT = 'cl-master-12';

type Row = Record<string, any>;
const tables: Record<string, Row[]> = {
  taxguard_sessions: [],
  taxguard_identities: [],
  taxguard_members: [],
  taxguard_staff_assignments: [],
  taxguard_clients: [],
};

function syntheticSupabaseAdmin() {
  return {
    auth: {
      admin: {
        mfa: {
          listFactors: async () => ({ data: { factors: [{ status: 'verified' }] }, error: null }),
        },
      },
    },
    rpc: async () => ({ data: null, error: { code: '42883', message: 'synthetic store' } }),
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = [];
      const rows = () => (tables[table] ?? []).filter(r => filters.every(f => f(r)));
      const builder: any = new Proxy(
        {},
        {
          get: (_t, key) => {
            if (key === 'eq') return (c: string, v: unknown) => { filters.push(r => r[c] === v); return builder; };
            if (key === 'in') return (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return builder; };
            if (key === 'maybeSingle' || key === 'single') return async () => ({ data: rows()[0] ?? null, error: null });
            if (key === 'then') return (res: any, rej: any) => Promise.resolve({ data: rows(), error: null }).then(res, rej);
            return () => builder;
          },
        },
      );
      return builder;
    },
  } as any;
}

describe('TaxGuard Master Development 12.0 — Development Control Center & Enterprise Acceptance', () => {
  const tokens: Record<string, string> = {};
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TAXGUARD_TENANT_ID', TENANT);
    for (const role of ['client', 'accountant', 'reviewer', 'bookkeeper', 'practice_manager', 'admin', 'super_admin']) {
      const uid = `m12-${role}`;
      const clientId = role === 'client' ? CLIENT : '';
      tables.taxguard_identities.push({
        uid,
        tenant_id: TENANT,
        user_data: { id: uid, email: `${uid}@example.invalid`, name: uid, role, status: 'active' },
      });
      tables.taxguard_members.push({ tenant_id: TENANT, uid, role, status: 'active', client_id: clientId });
      if (clientId) {
        tables.taxguard_clients.push({ tenant_id: TENANT, client_id: clientId, owner_uid: uid });
      }
      const token = `tg_live_${randomBytes(32).toString('hex')}`;
      tables.taxguard_sessions.push({
        session_token_hash: createHash('sha256').update(token).digest('hex'),
        uid,
        tenant_id: TENANT,
        revoked: false,
        expires_at: Date.now() + 3_600_000,
        auth_time: Math.floor(Date.now() / 1000),
        aal: 'aal2',
      });
      tokens[role] = token;
    }
    setSupabaseAdmin(syntheticSupabaseAdmin());
    const app = createProductionApp();
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    vi.unstubAllEnvs();
  });

  it('dynamically calculates all 230 requirements, 112 controls, 18 workflows, 7 core roles, and 61 AI agents without hardcoding', async () => {
    const snapshot = await buildDevelopmentControlCenterSnapshot({
      checkSchemaReadiness: async () => ({
        state: 'DATABASE_SCHEMA_INCOMPLETE',
        verifiedTablesCount: 6,
        totalRequiredTables: 15,
        description: 'Synthetic schema check',
        checkedAt: '2026-12-04T08:00:00.000Z',
      }),
    });

    expect(snapshot.canonicalImplementation.denominator).toBe(230);
    expect(snapshot.canonicalValidation.denominator).toBe(230);
    expect(snapshot.enterpriseControls.totalControls).toBe(112);
    expect(snapshot.taxWorkflows.totalStages).toBe(18);
    expect(snapshot.taxWorkflows.deterministicGatesValidated).toBe(18);
    expect(snapshot.coreRoles.totalCoreRoles).toBe(7);
    expect(snapshot.coreRoles.readShellsValidated).toBe(7);
    expect(snapshot.coreRoles.illustrativeRolesCount).toBe(3);
    expect(snapshot.aiWorkforce.totalCanonicalAgents).toBe(61);
    expect(snapshot.aiWorkforce.authorizedOperationalAgents).toBe(60);
    expect(snapshot.aiWorkforce.specializedHandlersImplemented).toBe(60);
    expect(snapshot.aiWorkforce.a39ReservedFailClosed).toBe(true);
    expect(snapshot.databaseReadiness.supabaseProjectRef).toBe('yialkjanoxqrlcsbykzc');
    expect(snapshot.productionReleaseStatus).toBe('DATABASE_COMMISSIONING_INCOMPLETE');
    expect(snapshot.openDefects.p0Blockers).toBeGreaterThanOrEqual(1);

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toMatch(/postgresql:\/\/|eyJhbGciOi|sk_live_|re_[A-Za-z0-9]{16,}/);
  });

  it('enforces administrator-only access on GET /api/development-control-center', async () => {
    const anon = await fetch(`${origin}/api/development-control-center`);
    expect(anon.status).toBe(401);

    for (const nonAdmin of ['client', 'accountant', 'reviewer', 'bookkeeper', 'practice_manager']) {
      const res = await fetch(`${origin}/api/development-control-center`, {
        headers: { Authorization: `Bearer ${tokens[nonAdmin]}` },
      });
      expect(res.status, `role ${nonAdmin} must be denied`).toBe(403);
    }

    const adminRes = await fetch(`${origin}/api/development-control-center`, {
      headers: { Authorization: `Bearer ${tokens.admin}` },
    });
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get('cache-control')).toContain('no-store');
    const body = await adminRes.json();
    expect(body.releaseTrack).toMatch(/^TAXGUARD_MASTER_DEVELOPMENT_1[23]_0$/);
    expect(body.canonicalImplementation.denominator).toBe(230);
    expect(body.enterpriseControls.totalControls).toBe(112);
    expect(body.aiWorkforce.a39ReservedFailClosed).toBe(true);
  });

  it('registers dev_control in ADMIN_TABS and renders DevelopmentControlCenterPanel cleanly', async () => {
    expect(ADMIN_TABS).toContain('dev_control');
    const snapshot = await buildDevelopmentControlCenterSnapshot({
      checkSchemaReadiness: async () => ({
        state: 'DATABASE_SCHEMA_INCOMPLETE',
        verifiedTablesCount: 6,
        totalRequiredTables: 15,
        description: 'Synthetic schema check',
        checkedAt: '2026-12-04T08:00:00.000Z',
      }),
    });
    const html = renderToStaticMarkup(<DevelopmentControlCenterPanel initialData={snapshot} />);
    expect(html).toContain('Development Control Center');
    expect(html).toContain('DATABASE_COMMISSIONING_INCOMPLETE');
    expect(html).toContain('Canonical Implementation');
    expect(html).toContain('Enterprise Controls');
    expect(html).toContain('AI Workforce (A00-A60)');
    expect(html).toContain('A39 RESERVED');
    expect(html).toContain('<time dateTime=');
  });

  it('verifies all 60 operational AI agents have specialized handlers and A39 remains strictly reserved', () => {
    expect(CANONICAL_AGENTS).toHaveLength(61);
    expect(ALL_WORKFORCE_AGENT_SPECS).toHaveLength(61);
    for (const agent of CANONICAL_AGENTS) {
      expect(typeof SPECIALIZED_AGENT_HANDLERS[agent.agent_id]).toBe('function');
    }
    const a39 = ALL_WORKFORCE_AGENT_SPECS.find(s => s.agent_id === 'A39');
    expect(a39).toBeDefined();
    expect(a39?.allowed_roles).toEqual([]);
    expect(a39?.workflow_stages).toEqual([]);
  });

  it('verifies all 18 deterministic tax stage gates and all 7 core role workspace modules exist on disk', () => {
    const stageWords = [
      'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
      'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen',
    ];
    for (const word of stageWords) {
      expect(fs.existsSync(`src/server/taxguard/stage${word}ServerGate.ts`)).toBe(true);
    }
    const coreRoleFiles = [
      'src/components/portal/AuthenticatedClientDashboard.tsx',
      'src/components/workspace/AccountantWorkspace.tsx',
      'src/components/workspace/ReviewerWorkspace.tsx',
      'src/components/workspace/BookkeeperDashboard.tsx',
      'src/components/workspace/PracticeManagerDashboard.tsx',
      'src/components/workspace/ClientServiceDashboard.tsx',
      'src/components/admin/PracticeAdminWorkspace.tsx',
    ];
    for (const file of coreRoleFiles) {
      expect(fs.existsSync(file)).toBe(true);
    }
  });
});
