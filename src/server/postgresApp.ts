/**
 * DESTRIA TAX SERVICES LLC — Canonical Express Application Factory
 * Connects all 22 PostgreSQL business authorities and 5 modular API routers.
 */
import { createIntegrationsRouter } from './routes/integrationsRoutes';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { DbClient } from './db/postgres';
import { sendRouteError } from './middleware/routeSafety';
import { createAuthRouter } from './routes/authRoutes';
import { createPortalAndWorkflowRouter } from './routes/portalAndWorkflowRoutes';
import { createAccountingAndBillingRouter } from './routes/accountingAndBillingRoutes';
import { createVaultAndOperationsRouter } from './routes/vaultAndOperationsRoutes';
import { createAdminAndAiRouter } from './routes/adminAndAiRoutes';
import { checkRateLimit, newId, sanitizeText } from './security/authSecurity';

const DEFAULT_CAREER_OPENINGS = [
  {
    id: 'tax-manager-cpa',
    title: 'Senior Tax Manager (CPA)',
    department: 'Tax Advisory & Compliance',
    location: 'Columbia, SC / Hybrid',
    type: 'Full-Time',
    summary:
      'Lead complex corporate, partnership, and high-net-worth individual return reviews under IRS Circular 230.',
    responsibilities: [
      'Perform final technical reviews for Form 1040, 1120-S, 1065, and multi-state filings.',
      'Advise business owners on entity structuring, QSBS, and pass-through entity elections.',
      'Mentor tax preparers and uphold TaxGuard evidence traceability standards.',
    ],
    requirements: [
      'Active CPA license in good standing.',
      '5+ years of public accounting tax review experience.',
      'Strong command of IRC Subchapter K, Subchapter S, and multi-state apportionment.',
    ],
  },
  {
    id: 'staff-tax-accountant',
    title: 'Staff Tax Accountant',
    department: 'Tax Preparation',
    location: 'Columbia, SC / Remote',
    type: 'Full-Time',
    summary:
      'Prepare federal and state returns, workpapers, and book-to-tax reconciliations for individuals and SMBs.',
    responsibilities: [
      'Validate Stage 02 source documents and resolve Stage 03 discrepancies.',
      'Prepare trial balance adjustments and Schedule M-1/M-3 reconciliations.',
      'Collaborate directly with clients through the secure portal.',
    ],
    requirements: [
      'Bachelor’s degree in Accounting or Finance (EA or CPA candidate preferred).',
      '2+ years of tax preparation and general ledger experience.',
    ],
  },
  {
    id: 'senior-bookkeeper',
    title: 'Senior Client Bookkeeper',
    department: 'Accounting & Advisory',
    location: 'Remote (US)',
    type: 'Full-Time',
    summary:
      'Manage monthly period-close, payroll reconciliation, and audit-ready financial reporting packages.',
    responsibilities: [
      'Maintain clean general ledgers and monthly bank/credit reconciliations.',
      'Prepare tax-ready financial statements for annual transition to tax preparation.',
    ],
    requirements: [
      '3+ years of full-cycle bookkeeping experience.',
      'Proficiency in GAAP accruals and multi-entity chart of accounts.',
    ],
  },
];

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function applySecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
}

export function createTaxGuardApp(db: DbClient): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(applySecurityHeaders);
  // Provider callbacks are authenticated by an HMAC over the exact bytes received, so keep them for those paths only.
  app.use(express.json({ limit: '4mb', verify: (req, _res, buf) => { if (req.url?.startsWith('/api/integrations/')) (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf); } }));
  app.use(express.urlencoded({ extended: true, limit: '4mb' }));

  // Health, readiness & release metadata endpoints
  app.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'taxguard',
      databaseEngine: db.engine,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health', asyncHandler(async (_req, res) => {
    try {
      await db.query('SELECT 1 AS ok');
      res.status(200).json({
        status: 'ok',
        service: 'destria-taxguard',
        databaseEngine: db.engine,
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        error: 'Database health check failed.',
      });
    }
  }));

  app.get('/api/ready', asyncHandler(async (_req, res) => {
    try {
      const check = await db.query<{ authority_table_count: number; rpc_count: number; ready: boolean }>(
        'SELECT * FROM taxguard_schema_readiness()',
      );
      const row = check.rows[0];
      if (!row?.ready) {
        return res.status(503).json({ ready: false, ...row });
      }
      return res.status(200).json({
        ready: true,
        databaseEngine: db.engine,
        authorityTableCount: row.authority_table_count,
        rpcCount: row.rpc_count,
      });
    } catch {
      return res.status(503).json({ ready: false, error: 'Database not ready.' });
    }
  }));

  app.get('/api/version', (_req, res) => {
    res.status(200).json({
      name: 'Destria Tax Services LLC / TaxGuard',
      version: '1.0.0',
      releaseTrack: 'TAXGUARD-MASTER-23.10',
      databaseEngine: db.engine,
    });
  });

  // Public Consultation & Careers endpoints (persisted to PostgreSQL)
  app.get('/api/public/consultation-requests/consent', (_req, res) => {
    res.json({
      version: '2026-01',
      text: 'I acknowledge that submitting this consultation request does not establish a formal CPA-client engagement or confidential privilege until a written engagement letter is executed with Destria Tax Services, LLC.',
    });
  });

  app.post('/api/public/consultation-requests', asyncHandler(async (req, res) => {
    const rl = checkRateLimit(`consult:${req.ip || 'unknown'}`, 10, 60_000);
    if (!rl.allowed) {
      return res.status(429).json({ received: false, error: 'Too many consultation requests. Please wait a minute.' });
    }
    const body = req.body || {};
    if (body.website) {
      return res.status(200).json({ received: true, reference: 'DEST-FILTERED' });
    }
    if (!body.consent) {
      return res.status(400).json({ received: false, code: 'CONSULTATION_CONSENT_REQUIRED' });
    }
    const email = sanitizeText(body.email, 254);
    const fullName = sanitizeText(body.name || body.fullName, 160);
    if (fullName.length < 2) return res.status(400).json({ received: false, error: 'Your name is required.' });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ received: false, error: 'Valid email address is required.' });
    }

    const reference = `DEST-${Date.now().toString(36).toUpperCase()}-${newId('c').slice(-4).toUpperCase()}`;
    await db.query(
      `INSERT INTO taxguard_consultation_requests (
         reference, full_name, email, phone, service_interest, notes, consent_version
       )
       VALUES ($1, $2, $3, $4, $5, $6, '2026-01')`,
      [
        reference,
        fullName,
        email,
        sanitizeText(body.phone || '', 40) || null,
        sanitizeText(body.service || body.serviceInterest || body.category || 'Tax Consultation', 80),
        sanitizeText(body.notes || body.message || '', 2000) || null,
      ],
    );
    return res.status(201).json({ received: true, reference });
  }));

  app.get('/api/careers', (_req, res) => {
    res.json({ jobs: DEFAULT_CAREER_OPENINGS });
  });

  app.post('/api/careers/apply', asyncHandler(async (req, res) => {
    const rl = checkRateLimit(`career:${req.ip || 'unknown'}`, 8, 60_000);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Application rate limit reached.' });
    }
    const body = req.body || {};
    const applicantName = sanitizeText(body.fullName, 160);
    if (applicantName.length < 2) return res.status(400).json({ error: 'Your full name is required.' });
    const email = sanitizeText(body.email || '', 254);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    const applicationId = newId('capp');
    await db.query(
      `INSERT INTO taxguard_career_applications (
         application_id, job_id, full_name, email, phone, linkedin_url, cover_note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        applicationId,
        sanitizeText(body.jobId || 'general', 80),
        applicantName,
        email,
        sanitizeText(body.phone || '', 40) || null,
        sanitizeText(body.linkedinUrl, 240) || null,
        sanitizeText(body.coverLetter, 2000) || null,
      ],
    );
    return res.status(201).json({ message: 'Application received.', applicantId: applicationId });
  }));

  // 5 Canonical Modular Routers
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createPortalAndWorkflowRouter(db));
  app.use('/api', createAccountingAndBillingRouter(db));
  app.use('/api', createVaultAndOperationsRouter(db));
  app.use('/api', createAdminAndAiRouter(db));
  app.use('/api', createIntegrationsRouter(db));

  // API JSON 404 Boundary
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'API_NOT_FOUND' });
  });

  // Global Express Error Handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => sendRouteError(res, err));

  return app;
}
