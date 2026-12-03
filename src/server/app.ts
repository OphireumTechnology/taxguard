/**
 * TaxGuard AI — Express Application Factory
 *
 * Mounts security headers, durable session resolution, authentication,
 * durable public consultation intake, AI Governance Control Plane,
 * AI Workforce (A00–A60), admin audit log queries, and fail-closed
 * fallback for uncommissioned backend modules.
 */

import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from './db/database';
import { applySecurityHeaders } from './middleware/securityHeaders';
import {
  createAuthMiddleware,
  GOVERNANCE_READ_ROLES,
  requireRoles,
} from './middleware/auth';
import { createAuthRouter } from './routes/localExperimentalAuth.routes';
import { createStaffAccessRouter } from './routes/staffAccess.routes';
import { createPublicConsultationsRouter } from './routes/publicConsultations.routes';
import { createAiGovernanceRouter } from './routes/aiGovernance.routes';
import { createAiWorkforceRouter } from './routes/aiWorkforce.routes';
import { createCasesWorkflowRouter } from './routes/casesWorkflow.routes';
import { createOnboardingAndCollectionRouter } from './routes/onboardingAndCollection.routes';
import { createVaultAndLedgerRouter } from './routes/vaultAndLedger.routes';
import { createPracticeOperationsRouter } from './routes/practiceOperations.routes';
import { createFrontendBridgeRouter } from './routes/frontendBridge.routes';

const CAREERS_CATALOG = [
  {
    id: 'job_senior_tax_cpa',
    title: 'Senior Tax Manager (CPA)',
    department: 'Tax Advisory & Preparation',
    location: 'Remote / Houston, TX',
    type: 'Full-Time',
    status: 'open',
    summary:
      'Lead complex individual, partnership (1065), and S-Corp (1120-S) tax engagements and independent quality reviews.',
    description:
      'Oversee federal and multi-state tax return preparation, review complex tax positions, and mentor tax associates.',
    requirements: [
      'Active CPA license',
      '5+ years public accounting tax experience',
      'Multi-state compliance proficiency',
    ],
    postedDate: '2026-01-15',
  },
  {
    id: 'job_tax_accountant',
    title: 'Tax & Bookkeeping Associate',
    department: 'Client Accounting Services',
    location: 'Remote',
    type: 'Full-Time',
    status: 'open',
    summary:
      'Manage monthly close cycles, bank reconciliations, book-to-tax adjustments, and source document validation.',
    description:
      'Support small-business and high-net-worth clients with general ledger maintenance and Stage 02/03 document reconciliation.',
    requirements: [
      'Bachelor degree in Accounting or Finance',
      '2+ years bookkeeping/tax experience',
      'Strong attention to audit trails',
    ],
    postedDate: '2026-02-01',
  },
];

export function createTaxGuardApp(db: TaxGuardDatabase): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(applySecurityHeaders);

  // Resolve durable session from Bearer token if present
  app.use(createAuthMiddleware(db));

  // Public consultations route uses its own strict 8 KB JSON limit
  app.use('/api', createPublicConsultationsRouter(db));

  // Standard JSON body parser for remaining API routes
  app.use('/api', express.json({ limit: '1mb' }));

  // Health probe verifying live PostgreSQL connectivity
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await db.query('SELECT 1 AS ok');
      res.json({
        status: 'ok',
        healthStatus: 'healthy',
        service: 'destria-taxguard',
        database: {
          driver: db.driver,
          durable: db.durable,
          connected: true,
        },
        serverTimestamp: new Date().toISOString(),
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        healthStatus: 'unhealthy',
        service: 'destria-taxguard',
        database: {
          driver: db.driver,
          durable: db.durable,
          connected: false,
        },
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Durable auth, staff access, AI governance, AI workforce, and all 20 operational domain routers
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createStaffAccessRouter(db));
  app.use('/api/ai-governance', createAiGovernanceRouter(db));
  app.use('/api/ai-workforce', createAiWorkforceRouter(db));
  app.use('/api', createFrontendBridgeRouter(db));
  app.use('/api', createCasesWorkflowRouter(db));
  app.use('/api', createOnboardingAndCollectionRouter(db));
  app.use('/api', createVaultAndLedgerRouter(db));
  app.use('/api', createPracticeOperationsRouter(db));

  // Authenticated tenant audit trail read
  app.get(
    '/api/admin/audit-logs',
    requireRoles(db, GOVERNANCE_READ_ROLES, 'AUDIT_LOG_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      try {
        const result = await db.query(
          `SELECT audit_id, tenant_id, actor_uid, actor_role, action, resource_type, resource_id, outcome, details, created_at
           FROM taxguard_audit_events
           WHERE tenant_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [actor.tenantId, limit]
        );
        res.json({ items: result.rows });
      } catch {
        res.status(503).json({
          code: 'DURABLE_STORE_UNAVAILABLE',
          error: 'Unable to read audit logs.',
        });
      }
    }
  );

  // Authenticated provider readiness diagnostics
  app.get(
    '/api/admin/provider-readiness',
    requireRoles(db, GOVERNANCE_READ_ROLES, 'PROVIDER_READINESS_ROLE_DENIED'),
    (_req: Request, res: Response) => {
      res.json({
        providers: [
          {
            provider: 'PostgreSQL Durable Store',
            status: db.durable ? 'active' : 'test_isolated',
            description: `Active ${db.driver} database engine backing sessions, audit trails, consultations, and AI governance.`,
            lastChecked: new Date().toISOString(),
          },
          {
            provider: 'Supabase Identity & Vault',
            status: process.env.VITE_SUPABASE_URL ? 'configured' : 'unconfigured',
            description: 'External authentication and private document vault integration.',
            lastChecked: new Date().toISOString(),
          },
          {
            provider: 'Private AI Inference Engine',
            status: process.env.LOCAL_INFERENCE_ENDPOINT ? 'configured' : 'unconfigured',
            description: 'Dedicated private model runtime; no external LLM fallback.',
            lastChecked: new Date().toISOString(),
          },
          {
            provider: 'IRS MeF / State E-File Transmission',
            status: 'disabled',
            description: 'Permanently blocked pending separate owner commissioning and IRS EFIN authorization.',
            lastChecked: new Date().toISOString(),
          },
        ],
      });
    }
  );

  // Public careers catalog
  app.get('/api/careers/jobs', (_req: Request, res: Response) => {
    res.json({ jobs: CAREERS_CATALOG });
  });

  app.get('/api/careers/jobs/:id', (req: Request, res: Response) => {
    const job = CAREERS_CATALOG.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ code: 'JOB_NOT_FOUND', error: 'Job opening not found.' });
      return;
    }
    res.json({ job });
  });

  // Public reference tax-forms catalog (non-authoritative disclaimer preserved)
  app.get('/api/tax-forms', (_req: Request, res: Response) => {
    res.json({
      disclaimer: 'Reference catalog. Listing a form does not mean TaxGuard can prepare or file it.',
      catalogTaxYears: [2025, 2024, 2023],
      groups: [
        { id: 'individual-1040', label: 'Individual (Form 1040)' },
        { id: 'partnerships-1065', label: 'Partnerships (Form 1065)' },
        { id: 'c-corporations-1120', label: 'C Corporations (Form 1120)' },
        { id: 's-corporations-1120s', label: 'S Corporations (Form 1120-S)' },
        { id: 'state-local', label: 'State & Local Coverage' },
        { id: 'search-reference', label: 'Readiness & Pipeline Reference' },
      ],
      coreCategories: [],
      stateCategories: [],
      federalForms: [],
      states: [],
      preparationPipeline: [],
    });
  });

  // Fail-closed 503 for any uncommissioned / unimplemented API route
  app.use('/api', (_req: Request, res: Response) => {
    res.status(503).json({
      code: 'DURABLE_STORE_UNAVAILABLE',
      error: 'This backend endpoint requires hosted commissioning and is fail-closed in this environment.',
    });
  });

  // Controlled JSON / payload-size error handler
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Request payload exceeds the maximum permitted size.',
      });
      return;
    }
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({
        code: 'INVALID_JSON',
        error: 'Malformed JSON request body.',
      });
      return;
    }
    next(err);
  });

  return app;
}
