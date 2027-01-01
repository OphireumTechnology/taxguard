/**
 * Durable case workflow API (/api/cases). Development-only until proposal 026 is reviewed and
 * applied: answers only with an injected store or TAXGUARD_PRACTICE_STORE=durable against a
 * non-production project; not mounted in createProductionApp.
 */
import { SupabaseVaultStorage } from '../taxguard/documents/vaultIntegrations';
import { Router, type RequestHandler, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { CaseStore, CaseStoreError } from '../taxguard/practice/caseStore';
import { CaseFollowUpStore, type NoticeInput } from '../taxguard/practice/caseFollowUpStore';
import { PracticeStoreError } from '../taxguard/practice/practiceStore';
import { practiceStoreConfigured } from './practice.routes';

export function createCasesRouter(deps: { store?: () => CaseStore; followUp?: () => CaseFollowUpStore; authenticate?: RequestHandler } = {}) {
  const router = Router();
  let cached: CaseStore | null = null;
  const store = () => deps.store?.() ?? (cached ??= new CaseStore(getSupabaseAdmin() as any));
  let cachedFollowUp: CaseFollowUpStore | null = null;
  const followUp = () => deps.followUp?.() ?? (cachedFollowUp ??= new CaseFollowUpStore(getSupabaseAdmin() as any, path => new SupabaseVaultStorage(getSupabaseAdmin()).read(path)));
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.store && !practiceStoreConfigured()) return res.status(503).json({ code: 'CASE_STORE_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    const user = req.user;
    if (!user?.tenantId || user.status !== 'active' || ['client', 'prospective_client'].includes(user.role)) return res.status(403).json({ code: 'PRACTICE_ACCESS_DENIED' });
    next();
  });
  const run = (handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200): RequestHandler => async (req, res: Response) => {
    try { return res.status(status).json(await handler(req as AuthenticatedRequest)); }
    catch (error) {
      if (error instanceof CaseStoreError) return res.status(error.status).json({ code: error.code, ...(error.failedChecks.length ? { failedChecks: error.failedChecks } : {}) });
      if (error instanceof PracticeStoreError) return res.status(error.status).json({ code: error.code });
      return res.status(503).json({ code: 'CASE_STORE_UNAVAILABLE' });
    }
  };
  const t = (req: AuthenticatedRequest) => req.user!.tenantId!, u = (req: AuthenticatedRequest) => req.user!.id;
  const int = (v: unknown) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN; return Number.isSafeInteger(n) ? n : undefined; };
  router.get('/', run(req => store().queue(t(req), u(req), { role: req.query.role as string | undefined, stage: int(req.query.stage), status: req.query.status as string | undefined,
    taxYear: int(req.query.taxYear), after: req.query.cursor as string | undefined, limit: int(req.query.limit) })));
  router.get('/report', run(req => store().statusReport(t(req), u(req))));
  router.post('/', run(req => store().create(t(req), String(req.body?.clientId ?? ''), u(req), req.get('idempotency-key') || '',
    { engagementId: req.body?.engagementId, taxYear: int(req.body?.taxYear) as number, returnFamily: req.body?.returnFamily }), 201));
  router.get('/:caseId', run(req => store().detail(t(req), req.params.caseId, u(req))));
  router.post('/:caseId/advance', run(req => store().advance(t(req), req.params.caseId, u(req), int(req.body?.fromStage) as number, int(req.body?.version) as number,
    req.body?.attestation && typeof req.body.attestation === 'object' ? { confirmed: Array.isArray(req.body.attestation.confirmed) ? req.body.attestation.confirmed : [],
      statement: String(req.body.attestation.statement ?? '') } : undefined)));
  router.post('/:caseId/return', run(req => store().returnTo(t(req), req.params.caseId, u(req), int(req.body?.toStage) as number, int(req.body?.version) as number, req.body?.reason)));
  router.post('/:caseId/hold', run(req => store().setHold(t(req), req.params.caseId, u(req), req.body?.hold === true, int(req.body?.version) as number, req.body?.reason)));
  router.post('/:caseId/notes', run(req => store().addNote(t(req), req.params.caseId, u(req), req.get('idempotency-key') || '', req.body?.body), 201));
  router.post('/:caseId/team', run(req => store().restaff(t(req), req.params.caseId, u(req), { role: String(req.body?.role ?? ''), userId: String(req.body?.userId ?? ''),
    version: int(req.body?.version) as number, reason: String(req.body?.reason ?? '') })));
  // Open points of the case: answered by the team, closed by the reviewer or a manager who did not write the answer.
  router.get('/:caseId/exceptions', run(async req => ({ items: await followUp().listExceptions(t(req), req.params.caseId, u(req)) })));
  router.post('/:caseId/exceptions', run(req => followUp().openException(t(req), req.params.caseId, u(req), req.get('idempotency-key') || '',
    { kind: req.body?.kind, summary: req.body?.summary, documentId: req.body?.documentId || null }), 201));
  const moveException = (action: 'answer' | 'return' | 'close') => run(req => followUp().moveException(t(req), req.params.caseId, u(req), req.params.exceptionId,
    { action, version: int(req.body?.version) as number, note: String(req.body?.note ?? '') }));
  router.post('/:caseId/exceptions/:exceptionId/answer', moveException('answer'));
  router.post('/:caseId/exceptions/:exceptionId/return', moveException('return'));
  router.post('/:caseId/exceptions/:exceptionId/close', moveException('close'));
  // What follows after a return: letters from tax offices and the next year. Nothing is sent to an office from here.
  const noticeInput = (b: any): NoticeInput => ({ agency: b?.agency, jurisdiction: b?.jurisdiction || '', noticeCode: b?.noticeCode, noticeDate: b?.noticeDate, receivedDate: b?.receivedDate,
    responseDue: b?.responseDue || null, amountCents: b?.amountCents ?? null, summary: b?.summary, documentId: b?.documentId || null });
  router.get('/:caseId/notices', run(async req => ({ items: await followUp().listNotices(t(req), req.params.caseId, u(req)) })));
  router.post('/:caseId/notices', run(req => followUp().recordNotice(t(req), req.params.caseId, u(req), req.get('idempotency-key') || '', noticeInput(req.body)), 201));
  router.post('/:caseId/notices/:noticeId/status', run(req => followUp().moveNotice(t(req), req.params.caseId, u(req), req.params.noticeId,
    { to: String(req.body?.to ?? ''), version: int(req.body?.version) as number, outcome: req.body?.outcome, reason: req.body?.reason })));
  router.get('/:caseId/renewal', run(async req => ({ renewal: await followUp().renewal(t(req), req.params.caseId, u(req)) })));
  router.post('/:caseId/renewal', run(req => followUp().renew(t(req), req.params.caseId, u(req)), 201));
  router.post('/:caseId/renewal/items', run(req => followUp().proposeItem(t(req), req.params.caseId, u(req), req.get('idempotency-key') || '',
    { category: req.body?.category, description: req.body?.description, amountCents: req.body?.amountCents ?? null }), 201));
  router.post('/:caseId/renewal/items/:itemId/decision', run(req => followUp().decideItem(t(req), req.params.caseId, u(req), req.params.itemId, req.body?.decision, req.body?.reason)));
  router.get('/:caseId/file-seals', run(async req => ({ items: await followUp().seals(t(req), req.params.caseId, u(req)) })));
  router.post('/:caseId/file-seals', run(req => followUp().sealFile(t(req), req.params.caseId, u(req)), 201));
  router.get('/:caseId/file-seals/:sealId/check', run(req => followUp().checkSeal(t(req), req.params.caseId, u(req), req.params.sealId)));
  // The stored files themselves, beside the recorded checksums of a seal.
  router.get('/:caseId/file-bytes', run(req => followUp().fileBytes(t(req), req.params.caseId, u(req))));
  router.post('/:caseId/file-bytes', run(req => {
    const since = req.body?.since;
    if (since !== undefined && (typeof since !== 'string' || !/^\d{4}-\d\d-\d\dT[0-9:.]{8,15}(Z|[+-]\d\d:\d\d)$/.test(since))) throw new PracticeStoreError('CASE_INPUT_INVALID', 400);
    return followUp().compareFiles(t(req), req.params.caseId, u(req), since);
  }));
  return router;
}
