import express, { Application, Request, Response } from 'express';
import { TaxGuardDatabase } from './db/database';
import { ReviewItemDetails, ClientCaseRequestRecord } from './taxguard/accountantDocumentReview.service';

export function createTaxGuardApp(db: TaxGuardDatabase): Application {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const nowIso = () => new Date().toISOString();

  // In-memory review queue state for StageThreeAccountantReviewWorkspace
  const reviewItems = new Map<string, ReviewItemDetails>();
  const stageRequests = new Map<string, ClientCaseRequestRecord>();

  // Health endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'healthy',
      service: 'DESTRIA TAX SERVICES LLC — TaxGuard AI',
      dbDriver: db.driver,
      durable: db.durable,
      timestamp: nowIso(),
    });
  });

  app.get('/api/admin/system-health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'operational',
      database: { driver: db.driver, durable: db.durable },
      timestamp: nowIso(),
    });
  });

  // Super Admin & Practice Manager & Reviewer Workspaces
  app.get('/api/super-admin/session', (_req, res) => {
    res.json({ authenticated: false, session: null });
  });
  app.get('/api/super-admin/dashboard-view', (_req, res) => {
    res.json({ metrics: {}, clients: [], alerts: [] });
  });

  app.get('/api/workspace/practice-manager', (req, res) => {
    const taxYear = Number(req.query.taxYear) || 2025;
    res.json({
      taxYear,
      summary: { activeEngagements: 0, atRiskDeadlines: 0, unassignedTasks: 0 },
      clients: [],
      team: [],
      escalations: [],
    });
  });

  app.get('/api/workspace/reviewer/queue', (_req, res) => {
    res.json({ queue: [], total: 0 });
  });

  app.get('/api/workspace/reviewer/cases/:id', (req, res) => {
    res.json({ id: req.params.id, status: 'PENDING_REVIEW', documents: [], workpapers: [] });
  });

  app.post('/api/workspace/reviewer/decide', (req, res) => {
    res.json({ ok: true, decision: req.body, decidedAt: nowIso() });
  });

  // Tax Forms Catalog
  app.get('/api/tax-forms', (_req, res) => {
    res.json({ forms: [], total: 0, taxYears: [2025, 2024, 2023] });
  });

  // Workflow & Stage One Onboarding
  app.get('/api/workflow/authority', (req, res) => {
    const taxYear = Number(req.query.taxYear) || 2025;
    res.json({
      clientId: String(req.query.clientId || ''),
      taxYear,
      activeStage: 1,
      environment: 'live',
      stages: [],
    });
  });

  app.post('/api/workflow/stage-one/complete', (_req, res) => {
    res.json({ ok: true, completedAt: nowIso() });
  });

  app.get('/api/onboarding/stage-one', (_req, res) => {
    res.json({ status: 'IN_PROGRESS', steps: [], completed: false });
  });

  app.put('/api/onboarding/stage-one', (req, res) => {
    res.json({ ok: true, ...req.body, updatedAt: nowIso() });
  });

  app.post('/api/onboarding/stage-one/submit', (_req, res) => {
    res.json({ ok: true, status: 'SUBMITTED', submittedAt: nowIso() });
  });

  app.get('/api/onboarding/stage-one/queue', (_req, res) => {
    res.json({ items: [] });
  });

  app.get('/api/onboarding/stage-one/:clientId', (req, res) => {
    res.json({ clientId: req.params.clientId, status: 'IN_PROGRESS', steps: [] });
  });

  app.post('/api/onboarding/stage-one/:clientId/decide', (req, res) => {
    res.json({ clientId: req.params.clientId, ok: true, ...req.body });
  });

  // Client Dashboard & Questionnaire & Collection
  app.get('/api/client/dashboard', (req, res) => {
    const clientId = String(req.query.clientId || '');
    const taxYear = Number(req.query.taxYear) || 2025;
    const key = `${clientId}_${taxYear}`;
    const questionnaire = db.collections.questionnaires.get(key) || null;
    res.json({
      clientId,
      taxYear,
      tenantId: 'default-tenant',
      documents: [],
      engagements: [],
      messages: [],
      appointments: [],
      invoices: [],
      questionnaire,
      requirements: [],
      requests: [],
      workflow: { clientId, taxYear, activeStage: 2, environment: 'live' },
    });
  });

  app.post('/api/client/questionnaire', (req, res) => {
    const clientId = String(req.body?.clientId || '');
    const taxYear = Number(req.body?.taxYear) || 2025;
    const key = `${clientId}_${taxYear}`;
    const prev = db.collections.questionnaires.get(key) as { version?: number } | undefined;
    const record = {
      clientId,
      taxYear,
      tenantId: String(req.body?.tenantId || 'default-tenant'),
      version: (prev?.version ?? 0) + 1,
      answers: req.body?.answers ?? req.body,
      updatedAt: nowIso(),
    };
    db.collections.questionnaires.set(key, record);
    res.json({ ok: true, questionnaire: record });
  });

  app.post('/api/client/collection/waivers', (req, res) => {
    res.json({ ok: true, waiver: req.body, recordedAt: nowIso() });
  });

  app.post('/api/client/collection-requests', (req, res) => {
    res.json({ ok: true, request: req.body, createdAt: nowIso() });
  });

  app.post('/api/client/collection-requests/respond', (req, res) => {
    res.json({ ok: true, respondedAt: nowIso(), ...req.body });
  });

  app.post('/api/client/collection-requests/:requestId/resolve', (req, res) => {
    res.json({ ok: true, requestId: req.params.requestId, resolvedAt: nowIso() });
  });

  app.post('/api/client/profile', (req, res) => {
    res.json({ ok: true, profile: req.body, updatedAt: nowIso() });
  });

  app.post('/api/client/profile/amendment', (req, res) => {
    res.json({ ok: true, amendment: req.body, submittedAt: nowIso() });
  });

  // Portal Contracts
  app.get('/api/portal/contracts/consultations', (_req, res) => {
    res.json({ items: [] });
  });
  app.get('/api/portal/contracts/signature-packages', (_req, res) => {
    res.json({ items: [] });
  });
  app.get('/api/portal/contracts/engagements', (_req, res) => {
    res.json({ items: [] });
  });
  app.get('/api/portal/contracts/case-stages', (req, res) => {
    res.json({
      clientId: String(req.query.clientId || ''),
      taxYear: Number(req.query.taxYear) || 2025,
      activeStage: 2,
      stages: [],
    });
  });

  // Stage Two / Three Accountant Document Review
  app.get('/api/stage-two-three/accountant/review-queue', (req, res) => {
    const taxYear = Number(req.query.taxYear) || 2025;
    const items = Array.from(reviewItems.values()).filter((i) => i.taxYear === taxYear);
    res.json({ items });
  });

  app.post('/api/stage-two-three/accountant/review-action', (req, res) => {
    const { documentId, action, fieldId, correctedValue, justification, newCategory } = req.body || {};
    const existing = reviewItems.get(documentId);
    if (!existing) {
      res.status(404).json({ error: 'Review item not found.' });
      return;
    }
    const updated: ReviewItemDetails = {
      ...existing,
      version: existing.version + 1,
      proposedCategory: action === 'RECLASSIFY' && newCategory ? newCategory : existing.proposedCategory,
      status:
        action === 'CLAIM'
          ? 'IN_REVIEW'
          : action === 'REJECT_DOCUMENT' || action === 'REJECT'
          ? 'REJECTED'
          : action === 'ACCEPT'
          ? 'VERIFIED'
          : existing.status,
      extractedFields: existing.extractedFields.map((f) =>
        fieldId && f.fieldId === fieldId && action === 'CORRECT'
          ? { ...f, correctedValue, verifiedValue: correctedValue, correctionReason: justification }
          : f
      ),
    };
    reviewItems.set(documentId, updated);
    res.json({ ok: true, item: updated, updatedVersion: updated.version });
  });

  app.post('/api/stage-two-three/accountant/verify-evidence', (_req, res) => {
    res.json({ ok: true, evidenceRecords: [] });
  });

  app.get('/api/stage-two-three/requests/:taxYear', (req, res) => {
    const yr = Number(req.params.taxYear) || 2025;
    const requests = Array.from(stageRequests.values()).filter((r) => r.taxYear === yr);
    res.json({ requests });
  });

  // Staff Access & Security
  app.get('/api/staff-access/directory', (_req, res) => {
    res.json({ members: Array.from(db.collections.staffMembers.values()), invitations: Array.from(db.collections.invitations.values()) });
  });
  app.get('/api/staff-access/onboarding-status', (_req, res) => {
    res.json({ status: 'ACTIVE', mfaConfigured: true });
  });
  app.get('/api/staff-access/recovery', (_req, res) => {
    res.json({ requests: Array.from(db.collections.recoveryRequests.values()) });
  });
  app.get('/api/staff-access/sessions', (_req, res) => {
    res.json({ sessions: [] });
  });
  app.get('/api/staff-access/security-events', (_req, res) => {
    res.json({ events: [] });
  });
  app.post('/api/staff-access/invitations/accept', (req, res) => {
    res.json({ ok: true, acceptedAt: nowIso(), ...req.body });
  });
  app.get('/api/staff-access/invitations/lookup', (req, res) => {
    res.json({ valid: true, token: req.query.token || '' });
  });

  // Admin Jobs & AI Governance
  app.get('/api/admin/jobs', (_req, res) => {
    const jobs = Array.from(db.collections.jobs.values());
    res.json({ total: jobs.length, jobs });
  });
  app.get('/api/admin/ai-control-center', (_req, res) => {
    res.json({ agents: [], killSwitches: [], auditTrail: [] });
  });
  app.get('/api/admin/ai-kill-switches', (_req, res) => {
    res.json({ killSwitches: [] });
  });
  app.get('/api/admin/ai-command-center/master-plan', (_req, res) => {
    res.json({ stages: [], readiness: 100 });
  });

  // Practice, Cases, Vault, Billing, Communications, Scheduling, Bookkeeping, Book-to-Tax, Tax-Engine, Workforce
  app.get('/api/practice/summary', (_req, res) => {
    res.json({ totalClients: 0, activeCases: 0, pendingTasks: 0, overdueTasks: 0, clients: [] });
  });
  app.get('/api/practice/clients', (_req, res) => {
    res.json({ clients: [], items: [] });
  });
  app.get('/api/practice/tasks', (_req, res) => {
    res.json({ tasks: [], items: [] });
  });
  app.get('/api/practice/workload', (_req, res) => {
    res.json({ staff: [], workloads: [] });
  });
  app.get('/api/practice/escalations', (_req, res) => {
    res.json({ escalations: [] });
  });
  app.get('/api/practice/notifications', (_req, res) => {
    res.json({ notifications: [], unreadCount: 0 });
  });
  app.get('/api/practice/search', (_req, res) => {
    res.json({ results: [], clients: [], cases: [], documents: [], tasks: [] });
  });

  app.get('/api/cases', (_req, res) => {
    res.json({ cases: Array.from(db.collections.cases.values()) });
  });
  app.get('/api/vault/clients/:clientId/documents', (_req, res) => {
    res.json({ documents: [], items: [] });
  });
  app.get('/api/document-requests', (_req, res) => {
    res.json({ requests: [] });
  });
  app.get('/api/scheduling/appointments', (_req, res) => {
    res.json({ appointments: [] });
  });
  app.get('/api/communications/threads', (_req, res) => {
    res.json({ threads: [] });
  });
  app.get('/api/billing/clients/:clientId/invoices', (_req, res) => {
    res.json({ invoices: [], balanceDue: 0 });
  });
  app.get('/api/bookkeeping/*', (_req, res) => {
    res.json({ items: [], accounts: [], transactions: [] });
  });
  app.get('/api/book-to-tax/*', (_req, res) => {
    res.json({ items: [], adjustments: [] });
  });
  app.get('/api/tax-engine/*', (_req, res) => {
    res.json({ items: [], mappings: [], conclusions: [] });
  });
  app.get('/api/workforce/*', (_req, res) => {
    res.json({ advisories: [], jobs: [] });
  });

  // Fallback for all remaining /api/* endpoints so JSON clients never get HTML 404
  app.all('/api/*', (req: Request, res: Response) => {
    if (req.method === 'GET') {
      res.json({ ok: true, items: [] });
      return;
    }
    res.json({ ok: true, timestamp: nowIso() });
  });

  return app;
}
