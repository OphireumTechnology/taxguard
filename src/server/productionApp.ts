import { allowedProductionOrigins } from './config/productionStartupConfig';
import { slowRequests } from './middleware/slowRequests';
import { createAiGovernanceRouter } from './routes/ai-governance.routes';
import { createAiWorkforceRouter } from './routes/ai-workforce.routes';
import express, { type Request, type RequestHandler } from 'express';
import { authenticateToken } from './auth';
import { requireOperationalAdministrator } from './operationalDiagnostics';
import { buildDevelopmentControlCenterSnapshot } from './developmentControlCenter';
import { createOperationalMetrics } from './operationalMetrics';
import { proxyTrustHops } from './config/proxyTrust';
import { authRouter } from './routes/auth.routes';
import { caseAuthorityRouter } from './routes/case-authority.routes';
import { profileAmendmentRouter } from './routes/profile-amendment.routes';
import { stageTwoThreeRouter } from './routes/stage-two-three.routes';
import { bookkeepingRouter } from './routes/bookkeeping.routes';
import { practiceOperationsRouter } from './routes/practice-operations.routes';
import { createAccountantDashboardRouter, type AccountantDashboardDeps } from './routes/accountantDashboard.routes';
import { taxFormsRouter } from './routes/taxForms.routes';
import { ProviderReadinessRegistry } from './taxguard/providerReadiness.service';
import {
  createHealthRouter,
  createLivenessHandler,
  createReadinessHandler,
  createVersionHandler,
} from './observability/health';
import { applyFramingPolicy } from './securityHeaders';
import { redirectLegacyPortal } from './legacyPortalRedirect';
import { createRegistrationDiagnosticsRouter } from './registrationLifecycle';
import { databaseRouteVerifier, mountCutoverRoutes, planCutover } from './routeCutover';
import { verifySchemaReadiness, type ReadinessRpcClient } from './schemaReadiness';
import { activateProductionPracticeStore, practiceStoreActivation, productionPracticeStoreRequested } from './taxguard/practice/practiceStoreConfig';
import { getSupabaseAdmin, isSupabaseServerConfigured } from './supabase';
import { createPracticeRouter } from './routes/practice.routes';
import { createOnboardingRouter } from './routes/onboarding-durable.routes';
import { createOnboardingStatusRouter } from './routes/onboarding-status.routes';
import { createDurableLiveWorkflowRouter } from './routes/durable-live-workflow.routes';
import { createCasesRouter } from './routes/cases.routes';
import { createVaultRouter } from './routes/vault.routes';
import { createBillingRouter } from './routes/billing.routes';
import { createStaffAccessRouter } from './routes/staff-access.routes';
import { createSuperAdminConsoleRouter } from './routes/superAdminConsole.routes';
import { createPaymentEventsRouter } from './routes/paymentEvents.routes';
import { createBookToTaxRouter } from './routes/bookToTax.routes';
import { createTaxEngineRouter } from './routes/taxEngine.routes';
import { createCommunicationsRouter } from './routes/communications.routes';
import { createSchedulingRouter } from './routes/appointments-durable.routes';
import { createJobsRouter } from './routes/jobs-durable.routes';
import { createDiagnosticsRouter } from './routes/diagnostics.routes';
import { createLegalMattersRouter } from './routes/legal-durable.routes';
import { createAuditCenterRouter } from './routes/audit-center.routes';
import { assertSharedRateLimitConfig } from './security/sharedRateLimitDefault';
import { createConsultationReviewRouter, createPublicConsultationRouter } from './routes/consultations.routes';
import { createClientPortalRouter, createClientSignaturesRouter } from './routes/client-portal.routes';
import { createReassignmentRouter } from './routes/reassignment.routes';
import { createCaseResolutionsDurableRouter } from './routes/case-resolutions-durable.routes';
import { createCaseMonitoringDurableRouter } from './routes/case-monitoring-durable.routes';
import { createOperationsRequestsDurableRouter } from './routes/operations-requests-durable.routes';
import { createProductionSecurityEvents } from './productionSecurityEvents';
import { runtimeProbes } from './observability/defaultProbes';
import { createOperationalAlertsRouter } from './observability/operationalAlerts';
import { productionErrorHandler } from './apiErrorHandler';
import {
  protectServerBuildArtifacts,
  resolveProductionDistPath,
  resolvePublicAssetsPath,
  createSpaFallbackHandler,
} from './staticAssetPolicy';

/** The durable router behind each route cutover key (src/server/routeCutover.ts). Built only when mounted. */
export const CUTOVER_ROUTER_FACTORIES: Readonly<Record<string, () => RequestHandler>> = Object.freeze({
  practice: () => createPracticeRouter(), 'stage-one': () => createOnboardingRouter(), cases: () => createCasesRouter(),
  vault: () => createVaultRouter(), billing: () => createBillingRouter(), 'book-to-tax': () => createBookToTaxRouter(),
  'tax-engine': () => createTaxEngineRouter(), communications: () => createCommunicationsRouter(), scheduling: () => createSchedulingRouter(),
  'legal-matters': () => createLegalMattersRouter(), 'audit-center': () => createAuditCenterRouter(), consultations: () => createConsultationReviewRouter(),
  'client-portal': () => createClientPortalRouter(), 'client-signatures': () => createClientSignaturesRouter(), reassignment: () => createReassignmentRouter(),
  'staff-access': () => createStaffAccessRouter(), 'super-admin': () => createSuperAdminConsoleRouter(),
  diagnostics: () => createDiagnosticsRouter({ probes: () => runtimeProbes() }),
  'payment-events': () => createPaymentEventsRouter(), jobs: () => createJobsRouter(), 'public-consultations': () => createPublicConsultationRouter(),
  'case-resolutions': () => createCaseResolutionsDurableRouter(),
  'case-monitoring': () => createCaseMonitoringDurableRouter(),
  'operations-requests': () => createOperationsRequestsDurableRouter(),
});

/** Shared Node/Cloud Functions boundary. Only durable APIs are released; clean frontend routes serve the SPA. */
export function createProductionApp(options?: { distPath?: string; publicPath?: string; accountantDashboard?: AccountantDashboardDeps }) {
  assertSharedRateLimitConfig();
  const app = express();
  app.disable('x-powered-by');
  const operationalMetrics=createOperationalMetrics();app.use('/api',operationalMetrics.middleware);
  app.use('/api', slowRequests());
  app.set('trust proxy', proxyTrustHops());

  const allowedOrigins = allowedProductionOrigins(process.env);

  // 1. Global / Security Middleware
  app.use((req, _res, next) => {
    if (req.url.startsWith('/taxguardApi/')) {
      req.url = req.url.slice('/taxguardApi'.length);
    } else if (req.url === '/taxguardApi') {
      req.url = '/';
    }
    next();
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    applyFramingPolicy(res, true);
    res.vary('Origin');
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      return res.status(403).json({ code: 'ORIGIN_DENIED' });
    }
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-session-token, X-Correlation-Id, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(protectServerBuildArtifacts);

  // 2. API Middleware and API Routes
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Fail closed if the managed runtime is accidentally configured as development.
    if (process.env.NODE_ENV !== 'production') {
      return res.status(503).json({ code: 'PRODUCTION_RUNTIME_REQUIRED' });
    }
    next();
  });

  // Durable record of refusals and lockouts, off unless the owner configures it (src/server/productionSecurityEvents.ts).
  const securityEvents = createProductionSecurityEvents({ client: () => getSupabaseAdmin() as any,
    verify: requirement => verifySchemaReadiness(isSupabaseServerConfigured() ? getSupabaseAdmin() as unknown as ReadinessRpcClient : null, requirement) });
  app.use(['/api', '/webhooks'], securityEvents.middleware);

  // Provider signatures cover the exact bytes received, so only the webhook paths keep them.
  app.use(express.json({ limit: '256kb', verify: (req, _res, buf) => { if (req.url?.startsWith('/webhooks/')) (req as Request & { rawBody?: Buffer }).rawBody = buf; } }));

  app.get('/healthz', createLivenessHandler());
  app.get('/api/health', (_req, res) =>
    res.json({ status: 'available' })
  );
  app.get('/api/ready', createReadinessHandler(() => runtimeProbes()));
  app.get('/api/version', createVersionHandler());

  // Liveness / readiness (public, no dependency details) and administrator diagnostics.
  app.use('/api/health', createHealthRouter({ probes: () => runtimeProbes(), authenticate: authenticateToken as any }));

  app.get('/api/provider-readiness', authenticateToken,requireOperationalAdministrator, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ providers: ProviderReadinessRegistry.getAllProviderStatuses() });
  });
  app.get('/api/development-control-center', authenticateToken, requireOperationalAdministrator, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const snapshot = await buildDevelopmentControlCenterSnapshot();
      res.json(snapshot);
    } catch {
      res.status(503).json({ code: 'DEVELOPMENT_CONTROL_CENTER_UNAVAILABLE' });
    }
  });
  app.get('/api/operational-metrics',authenticateToken,requireOperationalAdministrator,(_req,res)=>res.json({ ...operationalMetrics.snapshot(), securityEvents: securityEvents.status() }));
  app.use('/api/operational-alerts', createOperationalAlertsRouter({ probes: () => runtimeProbes(), authenticate: authenticateToken as any,
    serverErrors: () => operationalMetrics.snapshot().statusClasses['5xx'] }));

  app.get('/api/readiness', authenticateToken,requireOperationalAdministrator, async (_req, res) => {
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
    const isReady = dbStatus.isOperational && authStatus.isOperational && schemaResult.state === 'DATABASE_READY';
    res.status(isReady ? 200 : 503).json({
      status: isReady ? 'ready' : 'degraded',
      process: 'healthy',
      dependencies: {
        database: dbStatus.status,
        schema: schemaResult.state,
        authentication: authStatus.status,
        ai: ProviderReadinessRegistry.getProviderStatus('AI').status,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  // A narrow independently authorized read-only status: no case creation, no stage release.
  app.use('/api/portal/onboarding', createOnboardingStatusRouter());
  app.use('/api/registration', createRegistrationDiagnosticsRouter({ authenticate: authenticateToken as any }));
  app.use('/api/ai-governance', createAiGovernanceRouter());
  app.use('/api/ai-workforce', createAiWorkforceRouter());
  app.use('/api/live-workflow', createDurableLiveWorkflowRouter({}, 'reads'));
  app.use('/api/case-authority/client-onboarding', createDurableLiveWorkflowRouter({}, 'bundle'));
  app.use('/api/case-authority', caseAuthorityRouter);
  app.use(['/api/profile', '/api/profile-amendment'], profileAmendmentRouter);
  app.use(['/api/stage-two-three', '/api/stage-workflow'], stageTwoThreeRouter);
  app.use('/api/bookkeeping', bookkeepingRouter);
  app.use('/api/operations', practiceOperationsRouter);
  // Accountant dashboard: durable, tenant-scoped, AAL2 staff sessions only (read-only).
  app.use('/api/accountant', createAccountantDashboardRouter(options?.accountantDashboard));
  // Tax Forms Library: read-only reference catalog for practice staff.
  app.use('/api/tax-forms', taxFormsRouter);
  // Deliberately NOT released in production: /api/super-admin (local console) and the local
  // password / TOTP login routes (auth router returns 410 outside the Supabase session bridge).

  // Durable routers: production cutover gate (src/server/routeCutover.ts). Nothing is mounted unless requested,
  // every required proposal is owner-approved, and the read-only schema probe verifies the connected database.
  // Today no proposal is approved, so none is mounted and no probe runs.
  const cutoverPlan = planCutover(process.env.TAXGUARD_PRODUCTION_ROUTE_CUTOVER);
  const cutover = mountCutoverRoutes(app, cutoverPlan, { ...CUTOVER_ROUTER_FACTORIES,
    diagnostics: () => createDiagnosticsRouter({ probes: () => runtimeProbes(), serverErrors: () => operationalMetrics.snapshot().statusClasses['5xx'] }) },
    databaseRouteVerifier(cutoverPlan.eligible.length && isSupabaseServerConfigured() ? getSupabaseAdmin() as unknown as ReadinessRpcClient : null));
  // Production practice store: closed unless the owner activates it and the schema probe verifies the database
  // (src/server/taxguard/practice/practiceStoreConfig.ts). Verification is read-only and runs once at startup.
  if (productionPracticeStoreRequested()) {
    const client = isSupabaseServerConfigured() ? getSupabaseAdmin() as unknown as ReadinessRpcClient : null;
    void activateProductionPracticeStore(requirement => verifySchemaReadiness(client, requirement));
  }
  app.get('/api/route-cutover', authenticateToken, requireOperationalAdministrator, (_req, res) =>
    res.json({ routes: cutover.status(), practiceStore: practiceStoreActivation() }));

  // API production boundary: never allow unknown /api or /webhooks routes to reach SPA fallback
  app.use('/api', (_req, res) =>
    res.status(503).json({
      code: 'API_NOT_RELEASED',
      error: 'This service is not available for production use yet.',
    })
  );

  app.use(['/webhooks', '/webhooks/*'], (_req, res) =>
    res.status(404).json({
      code: 'WEBHOOK_NOT_FOUND',
      error: 'The requested webhook endpoint is not configured.',
    })
  );

  // Errors of the API and webhooks: logged without their message, answered with a correlation id.
  app.use(['/api', '/webhooks'], productionErrorHandler);

  // 3. Production Static Assets
  const publicDir = resolvePublicAssetsPath(options?.publicPath);
  const distDir = resolveProductionDistPath(options?.distPath);

  app.use(redirectLegacyPortal);

  app.use(
    protectServerBuildArtifacts,
    express.static(publicDir, {
      setHeaders: (res, filePath) => {
        if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      },
    })
  );

  app.use(protectServerBuildArtifacts, express.static(distDir));

  // 4. Frontend SPA Fallback
  app.get('*', createSpaFallbackHandler(distDir));

  // 5. Appropriate Error Handling
  app.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND' }));
  app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = error?.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500;
    res.status(status).json({ code: 'REQUEST_FAILED' });
  });

  return app;
}
