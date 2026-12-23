import './src/server/runtimeModeGuard';
import { createStaffAccessRouter, staffAccessDevelopmentConfigured } from './src/server/routes/staff-access.routes';
import { createPracticeRouter } from './src/server/routes/practice.routes';
import { createOnboardingRouter } from './src/server/routes/onboarding-durable.routes';
import { createCasesRouter } from './src/server/routes/cases.routes';
import { createVaultRouter } from './src/server/routes/vault.routes';
import { createBillingRouter } from './src/server/routes/billing.routes';
import { createPaymentEventsRouter } from './src/server/routes/paymentEvents.routes';
import { createBookToTaxRouter } from './src/server/routes/bookToTax.routes';
import { createTaxEngineRouter } from './src/server/routes/taxEngine.routes';
import { createCommunicationsRouter } from './src/server/routes/communications.routes';
import { createSchedulingRouter } from './src/server/routes/appointments-durable.routes';
import { createAuditCenterRouter } from './src/server/routes/audit-center.routes';
import { mountRetiredLegacyRoutes } from './src/server/routes/retiredLegacyRoutes';
import {
  createHealthRouter,
  createLivenessHandler,
  createReadinessHandler,
  createVersionHandler,
} from './src/server/observability/health';
import { authenticateToken } from './src/server/auth';
import { runtimeProbes } from './src/server/observability/defaultProbes';
import { createScanCallbackRouter } from './src/server/routes/vault-scan.routes';
import { FakeScanProvider, ScanCoordinator, scannerConfiguration } from './src/server/taxguard/documents/malwareScanning';
import { configureDurableSecurityEvents } from './src/server/taxguard/audit/securityEventSink';
import { practiceStoreConfigured } from './src/server/taxguard/practice/practiceStoreConfig';
import { createLegalMattersRouter } from './src/server/routes/legal-durable.routes';
import { createConsultationReviewRouter, createPublicConsultationRouter } from './src/server/routes/consultations.routes';
import { createPublicContactRouter } from './src/server/routes/contact-intake.routes';
import { createClientPortalRouter, createClientSignaturesRouter } from './src/server/routes/client-portal.routes';
import { createReassignmentRouter } from './src/server/routes/reassignment.routes';
import { createJobsRouter } from './src/server/routes/jobs-durable.routes';
import { startMfaResetWorker } from './src/server/mfaRecoveryCompletion';
import { configuredMfaResetProvider } from './src/server/mfaResetProvider';
import { getSupabaseAdmin } from './src/server/supabase';
import { SecurityEventRecorder, securityDenialObserver } from './src/server/securityEventRecorder';
import { legacyRouteBoundary } from './src/server/legacyRouteBoundary';
import { createAiGovernanceRouter } from './src/server/routes/ai-governance.routes';
import { createAiWorkforceRouter } from './src/server/routes/ai-workforce.routes';
import { createProductionApp } from './src/server/productionApp';
import { isProductionDispatchPath } from './src/server/productionRoutingBoundary';
import { buildDevelopmentControlCenterSnapshot } from './src/server/developmentControlCenter';
import { createAccountantDashboardRouter } from './src/server/routes/accountantDashboard.routes';
import { requireOperationalAdministrator } from './src/server/operationalDiagnostics';
import { createOperationalMetrics } from './src/server/operationalMetrics';
import { proxyTrustHops } from './src/server/config/proxyTrust';
import { createRegistrationDiagnosticsRouter } from './src/server/registrationLifecycle';
/**
 * DESTRIA TAX SERVICES LLC - Production Server Entry Point
 * Full-stack Express + Vite application with enterprise security headers,
 * role-based access control, cryptographic session handling, LIVE workflow,
 * and TaxGuard AI integration.
 */

import express from 'express';
import path from 'path';
import {
  protectServerBuildArtifacts,
  isApiOrServerOnlyPath,
  resolveProductionDistPath,
  resolvePublicAssetsPath,
  resolveProductionIndexHtmlPath,
  createSpaFallbackHandler,
} from './src/server/staticAssetPolicy';
import { applyFramingPolicy } from './src/server/securityHeaders';
import { caseAuthorityRouter } from './src/server/routes/case-authority.routes';
import { apiErrorHandler } from './src/server/apiErrorHandler';

import {
  initSeedPasswords
} from './src/server/auth';
import { developmentSettingsPresent } from './src/server/config/environmentRegistry';
import { bootstrapSuperAdministrator } from './src/server/superAdminBootstrap';
import { superAdminRouter } from './src/server/routes/superAdmin.routes';
import { taxFormsRouter } from './src/server/routes/taxForms.routes';

import {
  authRouter
} from './src/server/routes/auth.routes';

import {
  onboardingRouter
} from './src/server/routes/onboarding.routes';

import {
  documentsRouter
} from './src/server/routes/documents.routes';

import {
  integrationsRouter
} from './src/server/routes/integrations.routes';

import {
  careersRouter
} from './src/server/routes/careers.routes';

import {
  adminRouter
} from './src/server/routes/admin.routes';

import {
  securityRouter
} from './src/server/routes/security.routes';

import {
  accountantRouter
} from './src/server/routes/accountant.routes';

import {
  calendarRouter
} from './src/server/routes/calendar.routes';

import {
  consultationRoomRouter
} from './src/server/routes/consultationRoom.routes';

import {
  intakeRouter
} from './src/server/routes/intake.routes';

import {
  stagingRouter
} from './src/server/routes/staging.routes';

import {
  monitoringRouter
} from './src/server/routes/monitoring.routes';

import {
  taxguardRouter,
  handleLegacyTaxGuardRoute
} from './src/server/routes/taxguard.routes';

import {
  accountingIntakeRouter
} from './src/server/routes/accounting-intake.routes';

import {
  profileAmendmentRouter
} from './src/server/routes/profile-amendment.routes';

import {
  practiceConsoleRouter
} from './src/server/routes/practice-console.routes';

import {
  stageTwoThreeRouter
} from './src/server/routes/stage-two-three.routes';

import {
  bookkeepingRouter
} from './src/server/routes/bookkeeping.routes';

import {
  practiceOperationsRouter
} from './src/server/routes/practice-operations.routes';

/**
 * TaxGuard LIVE server-authoritative workflow.
 *
 * Final routes:
 *
 * GET  /api/live-workflow/state
 * POST /api/live-workflow/complete-stage
 * GET  /api/live-workflow/eligibility
 */
import liveWorkflowRouter
  from './src/server/routes/live-workflow.routes';

/**
 * M16 — TaxGuard AI Intelligence Layer.
 *
 * Final routes:
 *
 * GET  /api/taxguard-ai/health
 * POST /api/taxguard-ai/propose
 *
 * AI remains proposal-only.
 * It does not replace TaxGuard deterministic calculations,
 * verified authority, governance, or human approval.
 */
import taxguardAiRouter
  from './src/server/routes/taxguard-ai.routes';

import {
  db
} from './src/server/db';

import {
  AuthenticatedRequest
} from './src/server/auth';

import { ProviderReadinessRegistry } from './src/server/taxguard/providerReadiness.service';
import { ensureCanonicalTenantBootstrap } from './src/server/taxguard/tenantBootstrap';

// The runtime mode is settled by ./src/server/runtimeModeGuard (first import): the compiled artifact runs only as
// production and refuses any other explicit NODE_ENV before anything below initializes.
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const app =
  express();
const operationalMetrics=createOperationalMetrics();
app.set('trust proxy',proxyTrustHops());
app.use('/api',operationalMetrics.middleware);
let securityRecorder:SecurityEventRecorder|undefined;

const productionApi = createProductionApp();

const PORT = Number(process.env.PORT) || Number(process.env.APP_PORT) || 3000;

/**
 * ============================================================
 * INITIALIZATION
 * ============================================================
 */

if (process.env.NODE_ENV !== 'production') {
  if (practiceStoreConfigured()) {
    const recorder = new SecurityEventRecorder(getSupabaseAdmin() as any, process.env.TAXGUARD_TENANT_ID || '', 100, 'outbox');
    securityRecorder=recorder;
    db.securityEventSink = event => recorder.record(event);
    app.use('/api', securityDenialObserver(recorder));
    // Report only counters, never event content. Health monitoring must alert on failures/drops.
    const timer = setInterval(() => { const status = recorder.status(); if (status.failed || status.dropped) console.warn('[security-ingest]', status); }, 60_000);
    timer.unref();
    const dispatcher = setInterval(() => { void recorder.dispatch().catch(() => undefined); }, 1000);
    dispatcher.unref();
  }
  initSeedPasswords();
  const superAdmin = bootstrapSuperAdministrator();
  // Status only: no e-mail address, hash or secret is printed.
  if (superAdmin.status === 'provisioned') console.log('[auth] Local super administrator provisioned from environment (MFA required).');
  else if (superAdmin.status === 'rejected') console.warn(`[auth] Super administrator bootstrap refused: ${superAdmin.reason}`);
}
if (IS_PRODUCTION) {
  // These settings do nothing in production, but their presence means a development configuration was copied here.
  const misplaced = developmentSettingsPresent(process.env);
  if (misplaced.length) console.error(`[config] Development-only settings are present in production; remove them: ${misplaced.join(', ')}`);
  // Every API, webhook and liveness request goes to the production application, which is terminal for them (released
  // routes, 503 API_NOT_RELEASED, 404 WEBHOOK_NOT_FOUND). The match ignores case, exactly as Express mount paths do.
  // Defence in depth: should the production application ever pass a request on without answering, it ends here as a
  // 404 instead of continuing to the static or SPA layers below. Errors keep their normal path.
  app.use((req, res, next) => {
    if (!isProductionDispatchPath(req.path)) return next();
    return productionApi(req, res, (error?: unknown) => (error ? next(error) : res.status(404).json({ code: 'NOT_FOUND' })));
  });
}

/**
 * Development-only routers. They are attached to the application only outside production, so no production request,
 * whatever its path casing or encoding, can reach a development mount. devPreParsers carries the routers that need
 * their own body limits and therefore run before the global JSON parser.
 */
const devPreParsers = express.Router();
const devApi = express.Router();
if (!IS_PRODUCTION) app.use(devPreParsers);

// Public consultation requests (proposal 043) are mounted BEFORE the global body parsers so their
// own 8 KB JSON limit applies; development-only, 503 unless the durable store is configured.
devPreParsers.use('/api/public/consultation-requests', createPublicConsultationRouter());
// Contact intake (contract C8): prepared but disabled (503) until TAXGUARD_CONTACT_INTAKE=enabled AND an
// approved intake policy is recorded in the database. No e-mail is sent.
devPreParsers.use('/api/public/contact', createPublicContactRouter());
// Malware scanning (proposal 050): no real provider is commissioned. Only the local fake scanner can
// be configured (never in production); otherwise uploads stay quarantined. Status codes only.
const scanner = scannerConfiguration(process.env);
console.log('[malware-scanner] ' + (scanner.state === 'REFUSED' ? scanner.code : scanner.state));
const scanCoordinator = scanner.state === 'CONFIGURED' && practiceStoreConfigured() ? new ScanCoordinator(getSupabaseAdmin() as any, new FakeScanProvider()) : null;
// Provider callback, before the general JSON parser (own 2 KB limit, HMAC-authenticated).
devPreParsers.use('/api/vault-scan', createScanCallbackRouter({ coordinator: () => scanCoordinator, secret: () => scanner.state === 'CONFIGURED' ? scanner.callbackSecret : null,
  tenant: () => process.env.TAXGUARD_TENANT_ID || '' }));

/**
 * ============================================================
 * REQUEST BODY PARSERS
 * ============================================================
 */

app.use(
  express.json({
    limit: '50mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: '50mb'
  })
);

/**
 * ============================================================
 * CORS + SECURITY HEADERS
 * ============================================================
 *
 * Production frontend:
 *
 * https://destriataxservices.com
 * https://www.destriataxservices.com
 * https://artaxserv.com (legacy domain, during the transition)
 * https://www.artaxserv.com
 *
 * Production API:
 *
 * Render / Node / Express
 */

app.use(
  (
    req,
    res,
    next
  ) => {
    const allowedOrigins =
      new Set([
        'https://destriataxservices.com',
        'https://www.destriataxservices.com',
        'https://artaxserv.com',
        'https://www.artaxserv.com'
      ]);

    const requestOrigin =
      req.headers.origin;

    if (
      requestOrigin &&
      allowedOrigins.has(
        requestOrigin
      )
    ) {
      res.setHeader(
        'Access-Control-Allow-Origin',
        requestOrigin
      );

      res.setHeader(
        'Vary',
        'Origin'
      );
    }

    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );

    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-session-token, X-Correlation-Id, Idempotency-Key'
    );

    res.setHeader(
      'X-Content-Type-Options',
      'nosniff'
    );

    res.setHeader(
      'Referrer-Policy',
      'strict-origin-when-cross-origin'
    );

    /**
     * Development may be rendered in supported preview environments, so framing stays open there.
     * Production is never framable and is HTTPS-only (src/server/securityHeaders.ts).
     */
    applyFramingPolicy(res, process.env.NODE_ENV === 'production');

    if (
      req.method ===
      'OPTIONS'
    ) {
      return res.sendStatus(
        200
      );
    }

    next();
  }
);

if (!IS_PRODUCTION) app.use(devApi);

/**
 * ============================================================
 * PRODUCTION HEALTH
 * ============================================================
 */

devApi.get(
  '/api/health',
  (
    _req,
    res
  ) => {
    res.json({
      status:
        'healthy',

      firm:
        'DESTRIA TAX SERVICES LLC',

      location:
        'Columbia, South Carolina, USA',

      founder:
        'Desmond Hinds',

      tagline:
        'Preserving Wealth. Building Legacies.',

      serverTime:
        new Date()
          .toISOString()
    });
  }
);

// Canonical liveness, readiness, and non-secret version endpoints (Section 24).
const serverProbes = () => runtimeProbes({
  scanCoordinator: () => scanCoordinator,
  securityEvents: () => securityRecorder ? { mode: 'DURABLE_OUTBOX', ...securityRecorder.status() } : { mode: 'MEMORY_ONLY' },
});
devApi.get('/healthz', createLivenessHandler());
devApi.get('/api/ready', createReadinessHandler(serverProbes));
devApi.get('/api/version', createVersionHandler());

// Liveness / readiness (public, no dependency details) and administrator diagnostics.
devApi.use('/api/health', createHealthRouter({ probes: serverProbes, authenticate: authenticateToken as any }));

devApi.get(
  '/api/provider-readiness',
  authenticateToken,requireOperationalAdministrator,
  (
    _req,
    res
  ) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      providers: ProviderReadinessRegistry.getAllProviderStatuses()
    });
  }
);
devApi.get('/api/development-control-center', authenticateToken, requireOperationalAdministrator, async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const snapshot = await buildDevelopmentControlCenterSnapshot();
    res.json(snapshot);
  } catch {
    res.status(503).json({ code: 'DEVELOPMENT_CONTROL_CENTER_UNAVAILABLE' });
  }
});
devApi.get('/api/operational-metrics',authenticateToken,requireOperationalAdministrator,async(_req,res)=>{
 try{res.json({http:operationalMetrics.snapshot(),security:securityRecorder?{producer:securityRecorder.status(),outbox:await securityRecorder.durableStatus()}:{configured:false}});}
 catch{res.status(503).json({code:'OPERATIONAL_METRICS_UNAVAILABLE'});}
});

devApi.get(
  '/api/readiness',
  authenticateToken,requireOperationalAdministrator,
  async (
    _req,
    res
  ) => {
    res.setHeader('Cache-Control', 'no-store');
    const dbStatus = ProviderReadinessRegistry.getProviderStatus('DATABASE');
    const authStatus = ProviderReadinessRegistry.getProviderStatus('AUTHENTICATION');
    const schemaResult = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness().catch(() => ({
      state: 'DATABASE_UNAVAILABLE' as const,
      verifiedTablesCount: 0,
      totalRequiredTables: 6,
      description: 'Schema verification check failed.',
      checkedAt: new Date().toISOString(),
    }));

    const isReady =
      process.env.NODE_ENV !== 'production' ||
      (dbStatus.isOperational && authStatus.isOperational && schemaResult.state === 'DATABASE_READY');

    res.status(isReady ? 200 : 503).json({
      status: isReady ? 'ready' : 'degraded',
      process: 'healthy',
      dependencies: {
        database: dbStatus.status,
        schema: schemaResult.state,
        authentication: authStatus.status,
        ai: ProviderReadinessRegistry.getProviderStatus('AI').status
      },
      timestamp: new Date().toISOString()
    });
  }
);

/**
 * ============================================================
 * API ROUTES
 * ============================================================
 */

devApi.use(
  '/api/auth',
  authRouter
);
devApi.use('/api/registration', createRegistrationDiagnosticsRouter({ authenticate: authenticateToken as any }));

// New durable staff identity APIs are guarded for approved non-production projects only.
devApi.use('/api/staff-access', createStaffAccessRouter());
// MFA reset jobs (proposal 034) run only with the development staff-access APIs and a configured provider.
if (staffAccessDevelopmentConfigured()) {
  const mfaProvider = configuredMfaResetProvider();
  if (mfaProvider) startMfaResetWorker({ client: getSupabaseAdmin, tenant: process.env.TAXGUARD_TENANT_ID || '', provider: mfaProvider, workerId: 'server-' + process.pid });
}
// Durable security events (proposal 048): only with a durable store and a fingerprint secret; status code only.
// The legacy queue is retained for isolated compatibility tests, never installed alongside
// the authoritative outbox. No network-address fingerprint is required by the minimal outbox.
console.log('[security-events] ' + (securityRecorder?'DURABLE_OUTBOX':configureDurableSecurityEvents(process.env,false,()=>getSupabaseAdmin() as any)));
// Client and engagement management (proposal 025): development-only, 503 unless configured.
devApi.use('/api/practice', createPracticeRouter());
// Durable Stage 01 onboarding (proposal 20261018030000): same boundary as the practice store.
devApi.use('/api/stage-one', createOnboardingRouter());
devApi.use('/api/cases', createCasesRouter());
devApi.use('/api/vault', createVaultRouter({ scanRequests: () => scanCoordinator }));
devApi.use('/api/billing', createBillingRouter());
devApi.use('/webhooks/payments/stripe', createPaymentEventsRouter());
devApi.use('/api/book-to-tax', createBookToTaxRouter());
devApi.use('/api/tax-engine', createTaxEngineRouter());
// Durable client / staff messaging (proposal 039): development-only, 503 unless configured.
devApi.use('/api/communications', createCommunicationsRouter());
// Durable appointments and scheduling (proposal 040): development-only, 503 unless configured.
devApi.use('/api/scheduling', createSchedulingRouter());
// Read-only administrative audit center (proposal 041): development-only, 503 unless configured.
devApi.use('/api/audit-center', createAuditCenterRouter());
// Durable legal-coordination tracking (proposal 042): development-only, 503 unless configured.
devApi.use('/api/legal-matters', createLegalMattersRouter());
// Staff review of consultation requests (proposal 043): development-only, 503 unless configured.
devApi.use('/api/consultations', createConsultationReviewRouter());
// Client-portal engagement reads (proposal 044): development-only, 503 unless configured.
devApi.use('/api/client-portal', createClientPortalRouter());
// Stage 11 signature package status for clients (proposal 20261019190000): development-only, 503 unless configured.
devApi.use('/api/client-signatures', createClientSignaturesRouter());
// Durable reassignment requests (proposal 045): development-only, 503 unless configured.
devApi.use('/api/reassignment', createReassignmentRouter());
// Durable background job queue (proposal 20261019240000): development-only, 503 unless configured.
devApi.use('/api/jobs', createJobsRouter());

devApi.use('/api', legacyRouteBoundary());
devApi.use(
  '/api/onboarding',
  onboardingRouter
);

devApi.use(
  '/api/documents',
  documentsRouter
);

// Retired in Phase 10 (durable replacements, no remaining consumers): /api/engagements,
// /api/appointments, /api/payments, /api/messages, /api/legal and /api/assignments answer 410.
mountRetiredLegacyRoutes(devApi);

devApi.use(
  '/api/integrations',
  integrationsRouter
);

devApi.use(
  '/api/careers',
  careersRouter
);

devApi.use(
  '/api/admin',
  adminRouter
);

devApi.use(
  '/api/super-admin',
  superAdminRouter
);

devApi.use(
  '/api/tax-forms',
  taxFormsRouter
);

devApi.use(
  '/api/security',
  securityRouter
);

// Block 102: with the durable store configured, the accountant dashboard reads the durable case directory, as in the
// production app, so its rows carry the durable case id. The other legacy accountant routes are unchanged.
if (practiceStoreConfigured()) devApi.use('/api/accountant', createAccountantDashboardRouter());
devApi.use(
  '/api/accountant',
  accountantRouter
);

devApi.use(
  '/api/calendar',
  calendarRouter
);

devApi.use(
  '/api/consultation-rooms',
  consultationRoomRouter
);

devApi.use(
  '/api/intake',
  intakeRouter
);

devApi.use(
  '/api/staging',
  stagingRouter
);

devApi.use(
  '/api/monitoring',
  monitoringRouter
);

devApi.use(
  '/api/taxguard',
  taxguardRouter
);

devApi.use(
  '/api/accounting-intake',
  accountingIntakeRouter
);

devApi.use(
  ['/api/profile', '/api/profile-amendment'],
  profileAmendmentRouter
);

devApi.use(
  '/api/practice-console',
  practiceConsoleRouter
);

devApi.use(
  ['/api/stage-two-three', '/api/stage-workflow'],
  stageTwoThreeRouter
);

/**
 * ============================================================
 * TAXGUARD LIVE WORKFLOW AUTHORITY
 * ============================================================
 *
 * This must remain mounted before the SPA fallback.
 *
 * Final endpoints:
 *
 * GET  /api/live-workflow/state
 * POST /api/live-workflow/complete-stage
 * GET  /api/live-workflow/eligibility
 */

devApi.use(
  '/api/live-workflow',
  liveWorkflowRouter
);

devApi.use(
  '/api/bookkeeping',
  bookkeepingRouter
);

devApi.use(
  '/api/operations',
  practiceOperationsRouter
);

/**
 * ============================================================
 * M16 — TAXGUARD AI INTELLIGENCE
 * ============================================================
 *
 * Server-side only.
 *
 * Server-side AI gateway credentials are read from the server environment.
 * They are never exposed to the Vite frontend.
 *
 * Final endpoints:
 *
 * GET  /api/taxguard-ai/health
 * POST /api/taxguard-ai/propose
 *
 * Governance:
 *
 * AI proposes.
 * Evidence supports.
 * Rules validate.
 * Calculations compute.
 * Governance controls.
 * Authorized humans approve material tax decisions.
 *
 * External tax submission remains disabled.
 */

devApi.use('/api/ai-governance', createAiGovernanceRouter());
devApi.use('/api/ai-workforce', createAiWorkforceRouter());

devApi.use(
  '/api/taxguard-ai',
  taxguardAiRouter
);

/**
 * ============================================================
 * LEGACY TAXGUARD ROUTE
 * ============================================================
 *
 * Preserve existing compatibility/security behavior.
 */

app.use(
  [
    '/taxguard',
    '/taxguard/*'
  ],
  (
    req:
      AuthenticatedRequest,
    res,
    _next
  ) => {
    const authHeader =
      req.headers
        .authorization;

    const token =
      authHeader &&
      authHeader.startsWith(
        'Bearer '
      )
        ? authHeader.substring(
            7
          )
        : (
            req.headers[
              'x-session-token'
            ] as string
          );

    if (token) {
      const session =
        db.sessions.get(
          token
        );

      if (
        session &&
        Date.now() <=
          session.expiresAt
      ) {
        const user =
          db.users.get(
            session.userId
          );

        if (
          user &&
          user.status !==
            'disabled' &&
          user.status !==
            'suspended'
        ) {
          req.user =
            user;

          req.token =
            token;
        }
      }
    }

    handleLegacyTaxGuardRoute(
      req,
      res
    );
  }
);

devApi.use(
  '/api/case-authority',
  caseAuthorityRouter
);

/**
 * API & Webhook 404 boundaries:
 * Never allow unknown /api or /webhooks routes to reach static or SPA fallback.
 */
devApi.use(
  ['/webhooks', '/webhooks/*'],
  (_req, res) => {
    res.status(404).json({
      code: 'WEBHOOK_NOT_FOUND',
      error: 'The requested webhook endpoint is not configured.'
    });
  }
);

devApi.use(
  '/api',
  (_req, res) => {
    res.status(404).json({
      code: 'API_ROUTE_NOT_FOUND',
      error: 'The requested API endpoint does not exist.'
    });
  }
);

/**
 * Centralized API error handler to prevent internal stack or secret leaks.
 */
// On the parent app: errors from the global body parsers never enter a mounted router.
app.use('/api', apiErrorHandler);

/**
 * ============================================================
 * PUBLIC STATIC ASSETS
 * ============================================================
 */

app.use(
  protectServerBuildArtifacts,
  express.static(
    resolvePublicAssetsPath(),
    {
      setHeaders: (
        res,
        filePath
      ) => {
        if (
          filePath.match(
            /\.(png|jpg|jpeg|webp|gif|svg)$/i
          )
        ) {
          res.setHeader(
            'Cache-Control',
            'no-cache, must-revalidate'
          );
        }
      }
    }
  )
);

/**
 * ============================================================
 * SERVER STARTUP
 * ============================================================
 */

async function startServer() {
  // Local development without the durable practice store runs the embedded PostgreSQL application (getDb,
  // ensureSchema, createTaxGuardApp). It applies its own schema and seeds demo accounts, so it is never reachable in
  // production: there the reviewed production application above is the only API authority.
  if (!IS_PRODUCTION && !practiceStoreConfigured()) {
    const { startPostgresDevelopmentServer } = await import('./src/server/postgresDevServer');
    await startPostgresDevelopmentServer(PORT);
    return;
  }

  await ensureCanonicalTenantBootstrap().catch(err => console.warn('[Tenant Bootstrap] Warning:', err?.message || err));
  /**
   * Development:
   * Vite runs as Express middleware.
   */

  if (
    process.env.NODE_ENV !==
    'production'
  ) {
    const { createServer: createViteServer } = await import('vite');
    const vite =
      await createViteServer({
        server: {
          middlewareMode:
            true,
          hmr: false
        },

        appType:
          'spa'
      });

    // The development server can serve any file in the repository. Reference designs stay private, as they are in production.
    app.use((req, res, next) => {
      let requested = req.originalUrl;
      try { requested = decodeURIComponent(requested); } catch { /* the raw form is checked below */ }
      if (/design-reference/i.test(requested)) { res.sendStatus(404); return; }
      next();
    });
    app.use(
      vite.middlewares
    );
  } else {
    /**
     * Production:
     * serve the compiled Vite frontend.
     */

    const distPath =
      resolveProductionDistPath();

    /**
     * Redirect legacy /ar-tax-portal URLs.
     */

    app.use(
      (
        req,
        res,
        next
      ) => {
        if (
          req.path ===
            '/ar-tax-portal' ||
          req.path ===
            '/ar-tax-portal/'
        ) {
          return res.redirect(
            301,
            '/'
          );
        }

        if (
          req.path.startsWith(
            '/ar-tax-portal/'
          )
        ) {
          const cleanPath =
            req.path.replace(
              /^\/ar-tax-portal/,
              ''
            );

          return res.redirect(
            301,
            cleanPath || '/'
          );
        }

        next();
      }
    );

    /**
     * Serve compiled production assets.
     */

    app.use(
      protectServerBuildArtifacts,
      express.static(
        distPath
      )
    );

    /**
     * SPA fallback.
     *
     * Registered API routes are above this fallback.
     * Serves dist/index.html for clean frontend routes while excluding /api and /webhooks.
     */

    app.get(
      '*',
      createSpaFallbackHandler(distPath)
    );

    app.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND' }));
  }

  /**
   * Render provides PORT dynamically.
   *
   * Local development defaults to port 3000.
   */

  const server = app.listen(
    PORT,
    process.env.NODE_ENV !== 'production' && process.env.TAXGUARD_LISTEN_HOST === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0',
    () => {
      console.log(
        `[DESTRIA TAX SERVICES LLC] Server successfully initialized on port ${PORT}`
      );

      console.log(
        `[TaxGuard AI] OpenAI configured: ${
          Boolean(
            process.env
              .OPENAI_API_KEY
          )
            ? 'YES'
            : 'NO'
        }`
      );

      console.log(
        `[TaxGuard Engine] Supabase configured: ${
          Boolean(
            process.env
              .SUPABASE_URL
          )
            ? 'YES'
            : 'NO'
        }`
      );
    }
  );

  const gracefulShutdown = (signal: string) => {
    console.log(`[TaxGuard Server] Received ${signal}. Initiating graceful shutdown...`);
    server.close(() => {
      console.log('[TaxGuard Server] HTTP server closed gracefully.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('[TaxGuard Server] Forceful shutdown timeout exceeded.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

/**
 * ============================================================
 * FATAL STARTUP PROTECTION
 * ============================================================
 */

startServer()
  .catch(
    error => {
      console.error(
        'Fatal server startup error:',
        error
      );

      process.exit(
        1
      );
    }
  );
