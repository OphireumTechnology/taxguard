/**
 * TaxGuard Bookkeeping, General Ledger & Sync API Routes
 * Enterprise REST API for Double-Entry Accounting, Bank Reconciliation,
 * Trial Balance, Financial Statements, Book-to-Tax, and Accounting Sync.
 */

import { projectBookkeeper } from '../bookkeeperDashboardProjection';
import { projectDurableBookkeeper } from '../bookkeeperDurableProjection';
import { LedgerStoreError } from '../taxguard/bookkeeping/sqlLedgerStore';
import { Router, Response } from 'express';
import {
  authenticateToken,
  AuthenticatedRequest,
  blockRecruiterFromTaxRecords,
  resolveAuthorizedClientContext
} from '../auth';
import { db } from '../db';
import { globalBookkeepingEngine } from '../taxguard/bookkeeping/bookkeeping.engine';
import { randomUUID } from 'node:crypto';
import { AccountingSyncError, selectAccountingSyncStore, type AccountingSyncScope, type SyncExecution } from '../taxguard/bookkeeping/accountingSyncStore';
import { accountingProvider, AmbiguousProviderOutcomeError, isAccountingProviderName, providerIdempotencyKey } from '../taxguard/bookkeeping/accountingProviders';
import { registerLedgerDispatch } from './ledgerDispatch.routes';
import { selectLedger } from '../taxguard/bookkeeping/ledgerBackend';
import { explicitTaxYear, hasClientYearAccess, reachableClientIds } from '../staffScopedGrants';

export const bookkeepingRouter = Router();

// Bookkeeper grants are deliberately local; no preparer/reviewer authority is inherited.
bookkeepingRouter.get('/bookkeeper-clients', authenticateToken, (req: AuthenticatedRequest,res)=>{
  res.setHeader('Cache-Control','no-store');
  const user=req.user!;
  if(user.role!=='bookkeeper' || user.status!=='active' || !user.tenantId || (process.env.NODE_ENV==='production' && user.tenantId!==process.env.TAXGUARD_TENANT_ID?.trim()))return res.status(403).json({code:'BOOKKEEPER_SCOPE_DENIED'});
  // Whole-client grants plus clients reachable through an engagement / tax-year scoped grant.
  return res.json({tenantId:user.tenantId,clientIds:reachableClientIds(user)});
});
bookkeepingRouter.get('/bookkeeper-dashboard', authenticateToken, async (req: AuthenticatedRequest, res) => {
  res.setHeader('Cache-Control','no-store');
  const user=req.user!;
  if(user.role!=='bookkeeper' || user.status!=='active') return res.status(403).json({code:'BOOKKEEPER_REQUIRED'});
  const tenant=user.tenantId;
  const client=typeof req.query.clientId==='string'?req.query.clientId:'';
  const year=Number(req.query.taxYear);
  if(!tenant || !client || !hasClientYearAccess(user,client,explicitTaxYear(req)) || (req.query.tenantId && req.query.tenantId!==tenant) || (req.get('x-tenant-id') && req.get('x-tenant-id')!==tenant)) return res.status(403).json({code:'BOOKKEEPER_SCOPE_DENIED'});
  if(process.env.NODE_ENV==='production' && (!process.env.TAXGUARD_TENANT_ID || tenant!==process.env.TAXGUARD_TENANT_ID.trim())) return res.status(403).json({code:'BOOKKEEPER_SCOPE_DENIED'});
  if(!Number.isInteger(year) || year<2022 || year>9999) return res.status(400).json({code:'EXPLICIT_TAX_YEAR_REQUIRED'});
  const period=typeof req.query.periodId==='string'?req.query.periodId:undefined;
  // Durable ledger selected: the same panels read PostgreSQL; the database re-checks the assignment.
  const ledger=selectLedger();
  if(ledger.mode==='durable'){
    try {return res.json(await projectDurableBookkeeper(ledger.store,user.id,tenant,client,year,period));}
    catch(error){
      if(error instanceof LedgerStoreError) return res.status(error.status).json({code:error.code});
      if(error instanceof Error && error.message==='PERIOD_ACCESS_DENIED') return res.status(403).json({code:'PERIOD_ACCESS_DENIED'});
      return res.status(503).json({code:'LEDGER_UNAVAILABLE'});
    }
  }
  // The in-memory accounting engine is volatile. Never substitute it for production PostgreSQL.
  if(process.env.NODE_ENV==='production' || ledger.mode==='unavailable') return res.status(503).json({code:'DURABLE_ACCOUNTING_PROVIDER_REQUIRED'});
  try {return res.json(projectBookkeeper(globalBookkeepingEngine,tenant,client,year,period));}
  catch {return res.status(403).json({code:'PERIOD_ACCESS_DENIED'});}
});

bookkeepingRouter.use((req, res, next) => {
  if (process.env.NODE_ENV === 'production') {
    const configured = (process.env.TAXGUARD_TENANT_ID || '').trim();
    if (!configured) {
      return res.status(500).json({
        code: 'PRODUCTION_TENANT_REQUIRED',
        error: 'PRODUCTION_TENANT_REQUIRED: Missing authoritative production TAXGUARD_TENANT_ID.',
      });
    }
    const headerTenant = ((req.headers['x-tenant-id'] as string) || '').trim();
    if (headerTenant && headerTenant !== configured) {
      return res.status(403).json({
        code: 'CROSS_TENANT_ACCESS_DENIED',
        error: 'CROSS_TENANT_ACCESS_DENIED: Request tenant does not match authoritative production tenant.',
      });
    }
  }
  next();
});

bookkeepingRouter.use(authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res, next) => {
  if(req.user?.role==='bookkeeper') {
    // Bookkeepers use the durable ledger only: explicit client grant, deployment tenant, and the
    // database re-checks the assignment and forces their postings into independent review.
    if (selectLedger().mode !== 'durable') return res.status(403).json({code:'BOOKKEEPER_OPERATION_NOT_RELEASED'});
    const user = req.user;
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : typeof req.body?.clientId === 'string' ? req.body.clientId : '';
    const configured = (process.env.TAXGUARD_TENANT_ID || '').trim();
    // A whole-client grant, or an engagement / tax-year scoped grant for exactly the requested tax year.
    if (user.status !== 'active' || !user.tenantId || !clientId || !hasClientYearAccess(user, clientId, explicitTaxYear(req))
      || (process.env.NODE_ENV === 'production' && user.tenantId !== configured)) return res.status(403).json({code:'BOOKKEEPER_SCOPE_DENIED'});
    req.authorizedClientContext = { authUserId: user.id, clientId, tenantId: user.tenantId, role: user.role } as any;
    return next();
  }
  const requestedClientId =
    typeof req.query.clientId === 'string'
      ? req.query.clientId
      : typeof req.body?.clientId === 'string'
        ? req.body.clientId
        : undefined;
  // Durable ledger: staff staffed for one engagement and tax year reach that client for that year only (scoped
  // grant from the durable session; owner decision 2026-10-19). The database re-checks the assignment on every
  // call. Everything else (whole-client staff, administrators, local sessions) uses the shared resolver below.
  const scopedUser = req.user;
  const scopedYear = explicitTaxYear(req);
  if (selectLedger().mode === 'durable' && scopedUser && scopedUser.status === 'active' && scopedUser.tenantId && requestedClientId
      && !['client', 'prospective_client'].includes(scopedUser.role) && scopedYear !== undefined
      && !scopedUser.authorizedClientIds?.includes(requestedClientId) && hasClientYearAccess(scopedUser, requestedClientId, scopedYear)
      && (process.env.NODE_ENV !== 'production' || scopedUser.tenantId === (process.env.TAXGUARD_TENANT_ID || '').trim())) {
    req.authorizedClientContext = { authUserId: scopedUser.id, clientId: requestedClientId, tenantId: scopedUser.tenantId, role: scopedUser.role } as any;
    return next();
  }
  const context = resolveAuthorizedClientContext(req, res, 'bookkeeping', requestedClientId);
  if (!context) return;
  const configuredTenant = (process.env.TAXGUARD_TENANT_ID || '').trim();
  if (process.env.NODE_ENV === 'production' && context.tenantId !== configuredTenant) {
    return res.status(403).json({ error: 'Client tenant context is not authorized.', code: 'CLIENT_ACCESS_DENIED' });
  }
  req.authorizedClientContext = context;
  next();
});

// Durable / memory ledger persistence dispatch (see ledgerDispatch.routes.ts).
registerLedgerDispatch(bookkeepingRouter);

// Helper to resolve tenant and client IDs safely
function resolveScope(req: AuthenticatedRequest) {
  const user = req.user!;
  const context = req.authorizedClientContext!;
  const tenantId = context.tenantId;
  const clientId = context.clientId;
  const taxYear = Number(req.query.taxYear || req.body.taxYear) || 2025;

  return { tenantId, clientId, taxYear, user };
}

const CLIENT_ROLES = ['client', 'prospective_client'];
const LEDGER_REVIEWER_ROLES = ['reviewer', 'senior_reviewer', 'admin', 'super_admin'];
/** Records outside the authorized scope are reported as not found; maker-checker refusals as 403. */
function ledgerError(res: Response, err: any, fallback: string) {
  const message = typeof err?.message === 'string' ? err.message : fallback;
  const code = /^[A-Z_]+/.exec(message)?.[0];
  const status = code?.endsWith('_NOT_FOUND') ? 404 : code === 'MAKER_CHECKER_VIOLATION' ? 403 : 400;
  return res.status(status).json({ error: message, ...(code ? { code } : {}) });
}
function ledgerAudit(req: AuthenticatedRequest, action: string, resource: string, details: string) {
  const user = req.user!;
  db.logAudit({ userId: user.id, userName: user.name, userRole: user.role, action, resource, details, ipAddress: req.ip || 'unknown', severity: 'info' });
}

// ============================================================
// 1. CHART OF ACCOUNTS
// ============================================================

bookkeepingRouter.get('/chart-of-accounts', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  globalBookkeepingEngine.ensureDefaultChartOfAccounts(tenantId, clientId, '1040_SCHED_C', user.id);
  const accounts = globalBookkeepingEngine.getChartOfAccounts(tenantId, clientId);
  return res.json({ accounts });
});

bookkeepingRouter.post('/chart-of-accounts', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  if (['client', 'prospective_client'].includes(user.role)) {
    return res.status(403).json({ error: 'Only accountants and practice admins may create accounts in the chart of accounts.' });
  }

  try {
    const account = globalBookkeepingEngine.createAccount({
      tenantId,
      clientId,
      accountNumber: req.body.accountNumber,
      accountName: req.body.accountName,
      accountType: req.body.accountType,
      accountSubtype: req.body.accountSubtype,
      parentAccountId: req.body.parentAccountId,
      currency: 'USD',
      isActive: true,
      taxMapping: req.body.taxMapping,
      provenance: {
        source: 'MANUAL_ACCOUNTANT',
        creatorUid: user.id,
      },
    });

    db.logAudit({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'CHART_OF_ACCOUNTS_CREATED',
      resource: `Account #${account.accountNumber} (${account.accountName})`,
      details: `Added new ${account.accountType} account to client ledger.`,
      ipAddress: req.ip || 'unknown',
      severity: 'info',
    });

    return res.status(201).json({ account });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to create chart of account.' });
  }
});

// ============================================================
// 2. JOURNAL ENTRIES
// ============================================================

bookkeepingRouter.get('/journal-entries', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  const entries = globalBookkeepingEngine.getJournalEntries(tenantId, clientId, taxYear);
  return res.json({ entries });
});

bookkeepingRouter.post('/journal-entries', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear, user } = resolveScope(req);
  if (['client', 'prospective_client'].includes(user.role)) {
    return res.status(403).json({ error: 'Only professional accountants and reviewers may post journal entries.' });
  }

  try {
    const entry = globalBookkeepingEngine.createJournalEntry({
      tenantId,
      clientId,
      taxYear,
      periodId: req.body.periodId || `period_${tenantId}_${clientId}_${taxYear}`,
      postingDate: req.body.postingDate || new Date().toISOString().split('T')[0],
      transactionDate: req.body.transactionDate || new Date().toISOString().split('T')[0],
      description: req.body.description,
      reference: req.body.reference,
      source: req.body.source || 'MANUAL',
      isAdjusting: req.body.isAdjusting,
      adjustingType: req.body.adjustingType,
      lines: req.body.lines,
      creatorUid: user.id,
      documentProvenanceIds: req.body.documentProvenanceIds,
    });

    db.logAudit({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'JOURNAL_ENTRY_POSTED',
      resource: `Journal Entry #${entry.entryNumber}`,
      details: `Posted balancing double-entry journal ($${entry.totalDebit.toFixed(2)} debits/credits).`,
      ipAddress: req.ip || 'unknown',
      severity: 'info',
    });

    return res.status(201).json({ entry });
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to post journal entry.');
  }
});

// Review and approve adjusting journal entry (Maker-Checker enforced)
bookkeepingRouter.post('/journal-entries/:id/approve', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { user } = resolveScope(req);
  if (!['reviewer', 'senior_reviewer', 'admin', 'super_admin'].includes(user.role)) {
    return res.status(403).json({ error: 'Independent reviewer approval required for adjusting journal entries.' });
  }

  try {
    const { tenantId, clientId } = resolveScope(req);
    const approved = globalBookkeepingEngine.reviewAndApproveJournalEntry(req.params.id, user.id, { tenantId, clientId });

    db.logAudit({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'ADJUSTING_JOURNAL_ENTRY_APPROVED',
      resource: `Journal Entry #${approved.entryNumber}`,
      details: `Independent maker-checker review approved by ${user.name} (${user.role}). Entry status changed from PREPARED to POSTED.`,
      ipAddress: req.ip || 'unknown',
      severity: 'info',
    });

    return res.json({ message: 'Journal entry successfully approved by reviewer.', entry: approved });
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to approve journal entry.');
  }
});

// Corrections: prepare a reversing entry for independent approval (posted entries are never edited)
bookkeepingRouter.post('/journal-entries/:id/reverse', (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  if (CLIENT_ROLES.includes(user.role)) return res.status(403).json({ error: 'Only practice staff may prepare reversing entries.' });
  try {
    const reversal = globalBookkeepingEngine.reverseJournalEntry({ entryId: req.params.id, postingDate: req.body?.postingDate, reason: req.body?.reason,
      periodId: typeof req.body?.periodId === 'string' ? req.body.periodId : undefined, preparerUid: user.id, scope: { tenantId, clientId } });
    ledgerAudit(req, 'JOURNAL_ENTRY_REVERSAL_PREPARED', `Journal Entry #${reversal.reference}`, `Reversing entry #${reversal.entryNumber} prepared; independent approval required.`);
    return res.status(201).json({ entry: reversal });
  } catch (err: any) { return ledgerError(res, err, 'Failed to prepare reversing entry.'); }
});

// Accounting periods: creation, close (soft / hard) and reopen with justification
bookkeepingRouter.get('/periods', (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  return res.json({ periods: globalBookkeepingEngine.getPeriods(tenantId, clientId, taxYear) });
});
bookkeepingRouter.post('/periods', (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear, user } = resolveScope(req);
  if (CLIENT_ROLES.includes(user.role)) return res.status(403).json({ error: 'Only practice staff may define accounting periods.' });
  try {
    const period = globalBookkeepingEngine.openPeriod({ tenantId, clientId }, taxYear, req.body?.periodName, req.body?.startDate, req.body?.endDate);
    ledgerAudit(req, 'ACCOUNTING_PERIOD_OPENED', `Accounting period ${period.periodName}`, `Period ${period.startDate} to ${period.endDate} defined.`);
    return res.status(201).json({ period });
  } catch (err: any) { return ledgerError(res, err, 'Failed to define accounting period.'); }
});
bookkeepingRouter.post('/periods/:id/close', (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  if (!LEDGER_REVIEWER_ROLES.includes(user.role)) return res.status(403).json({ error: 'Closing an accounting period requires reviewer authority.' });
  const status = req.body?.status;
  if (status !== 'SOFT_CLOSED' && status !== 'HARD_CLOSED') return res.status(400).json({ error: 'status must be SOFT_CLOSED or HARD_CLOSED.', code: 'PERIOD_STATUS_TRANSITION_INVALID' });
  try {
    const period = globalBookkeepingEngine.closePeriod(req.params.id, status, user.id, { tenantId, clientId });
    ledgerAudit(req, 'ACCOUNTING_PERIOD_CLOSED', `Accounting period ${period.periodName}`, `Period set to ${status}.`);
    return res.json({ period });
  } catch (err: any) { return ledgerError(res, err, 'Failed to close accounting period.'); }
});
bookkeepingRouter.post('/periods/:id/reopen', (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  if (!LEDGER_REVIEWER_ROLES.includes(user.role)) return res.status(403).json({ error: 'Reopening an accounting period requires reviewer authority.' });
  try {
    const period = globalBookkeepingEngine.reopenPeriod(req.params.id, user.id, req.body?.reason, { tenantId, clientId });
    ledgerAudit(req, 'ACCOUNTING_PERIOD_REOPENED', `Accounting period ${period.periodName}`, 'Period reopened with recorded justification.');
    return res.json({ period });
  } catch (err: any) { return ledgerError(res, err, 'Failed to reopen accounting period.'); }
});

// ============================================================
// 3. TRANSACTIONS & INGESTION
// ============================================================

bookkeepingRouter.get('/transactions', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId } = resolveScope(req);
  const accountId = req.query.accountId as string | undefined;
  const transactions = globalBookkeepingEngine.getTransactions(tenantId, clientId, accountId);
  return res.json({ transactions });
});

bookkeepingRouter.post('/transactions/ingest', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  const { accountId, rawTransactions, provider } = req.body;

  if (!accountId || !Array.isArray(rawTransactions)) {
    return res.status(400).json({ error: 'accountId and rawTransactions array are required.' });
  }

  const batchId = `batch_${Date.now()}`;
  const result = globalBookkeepingEngine.ingestTransactions(
    tenantId,
    clientId,
    accountId,
    batchId,
    provider || 'CSV_UPLOAD',
    rawTransactions
  );

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'BANK_TRANSACTIONS_INGESTED',
    resource: `Batch #${batchId}`,
    details: `Ingested ${result.ingested.length} transactions (${result.duplicatesCount} potential duplicates flagged).`,
    ipAddress: req.ip || 'unknown',
    severity: 'info',
  });

  return res.status(201).json(result);
});

bookkeepingRouter.post('/transactions/:id/categorize', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear, user } = resolveScope(req);
  if (['client', 'prospective_client'].includes(user.role)) {
    return res.status(403).json({ error: 'Only accountants and reviewers can finalize transaction categorization.' });
  }

  try {
    const result = globalBookkeepingEngine.categorizeAndPostTransaction({
      transactionId: req.params.id,
      assignedAccountId: req.body.assignedAccountId,
      assignedTaxCategory: req.body.assignedTaxCategory,
      accountantUid: user.id,
      periodId: req.body.periodId || `period_default`,
      taxYear,
      notes: req.body.notes,
      scope: { tenantId, clientId },
    });

    return res.json(result);
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to categorize transaction.');
  }
});

bookkeepingRouter.post('/transactions/:id/match-document', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  const { documentId } = req.body;
  if (typeof documentId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(documentId)) return res.status(400).json({ error: 'documentId is required.' });

  try {
    const txn = globalBookkeepingEngine.matchDocumentToTransaction(req.params.id, documentId, user.id, { tenantId, clientId });
    return res.json({ transaction: txn });
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to match document.');
  }
});

// ============================================================
// 4. BANK RECONCILIATION
// ============================================================

bookkeepingRouter.post('/reconciliations/start', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  const { accountId, statementPeriodStart, statementPeriodEnd, statementBeginningBalance, statementEndingBalance, tolerance } = req.body;

  if (!accountId || statementBeginningBalance === undefined || statementEndingBalance === undefined) {
    return res.status(400).json({ error: 'accountId, beginning balance, and ending balance are required.' });
  }

  const recon = globalBookkeepingEngine.startReconciliation({
    tenantId,
    clientId,
    accountId,
    taxYear,
    statementPeriodStart: statementPeriodStart || new Date().toISOString().split('T')[0],
    statementPeriodEnd: statementPeriodEnd || new Date().toISOString().split('T')[0],
    statementBeginningBalance: Number(statementBeginningBalance),
    statementEndingBalance: Number(statementEndingBalance),
    tolerance: tolerance !== undefined ? Number(tolerance) : 0.0,
  });

  return res.status(201).json({ reconciliation: recon });
});

bookkeepingRouter.post('/reconciliations/:id/clear', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, user } = resolveScope(req);
  if (CLIENT_ROLES.includes(user.role)) return res.status(403).json({ error: 'Reconciliation work requires accountant or reviewer credentials.' });
  const { transactionId, isCleared } = req.body;
  if (!transactionId) return res.status(400).json({ error: 'transactionId is required.' });

  try {
    const updated = globalBookkeepingEngine.clearTransaction(req.params.id, transactionId, Boolean(isCleared), { tenantId, clientId });
    return res.json({ reconciliation: updated });
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to clear transaction.');
  }
});

bookkeepingRouter.post('/reconciliations/:id/finalize', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { user } = resolveScope(req);
  if (['client', 'prospective_client'].includes(user.role)) {
    return res.status(403).json({ error: 'Reconciliation finalization requires accountant or reviewer credentials.' });
  }

  try {
    const { tenantId, clientId } = resolveScope(req);
    const finalized = globalBookkeepingEngine.finalizeReconciliation(req.params.id, user.id, { tenantId, clientId });
    return res.json({ message: 'Reconciliation completed and locked.', reconciliation: finalized });
  } catch (err: any) {
    return ledgerError(res, err, 'Failed to finalize reconciliation.');
  }
});

// ============================================================
// 5. TRIAL BALANCE & FINANCIAL STATEMENTS
// ============================================================

bookkeepingRouter.get('/trial-balance', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  const tb = globalBookkeepingEngine.generateTrialBalance(tenantId, clientId, taxYear);
  return res.json({ trialBalance: tb });
});

bookkeepingRouter.get('/financial-statements', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  const statements = globalBookkeepingEngine.generateFinancialStatements(tenantId, clientId, taxYear);
  return res.json({ statements });
});

// ============================================================
// 6. BOOK-TO-TAX ADJUSTMENTS
// ============================================================

bookkeepingRouter.get('/book-to-tax', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear } = resolveScope(req);
  const adjustments = globalBookkeepingEngine.getBookToTaxAdjustments(tenantId, clientId, taxYear);
  return res.json({ adjustments });
});

bookkeepingRouter.post('/book-to-tax', authenticateToken, blockRecruiterFromTaxRecords, (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, clientId, taxYear, user } = resolveScope(req);
  if (['client', 'prospective_client'].includes(user.role)) {
    return res.status(403).json({ error: 'Only tax professionals may record book-to-tax adjustments.' });
  }

  try {
    const adj = globalBookkeepingEngine.createBookToTaxAdjustment({
      tenantId,
      clientId,
      taxYear,
      accountId: req.body.accountId,
      description: req.body.description,
      bookAmount: Number(req.body.bookAmount),
      taxAmount: Number(req.body.taxAmount),
      permanentOrTiming: req.body.permanentOrTiming || 'PERMANENT',
      scheduleM1Category: req.body.scheduleM1Category || 'MEALS_50_LIMIT',
      taxAuthorityCitation: req.body.taxAuthorityCitation || 'IRC Sec. 274(n)',
      preparerUid: user.id,
    });

    return res.status(201).json({ adjustment: adj });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to create book-to-tax adjustment.' });
  }
});

// ============================================================
// 7. ACCOUNTING SYNC (QUICKBOOKS / XERO)
// ============================================================
// Read-only by default. Write-back runs through the durable, database-enforced pipeline (proposal 20261203000000):
// client authorization -> staff preparation -> independent reviewer approval of the exact payload -> explicit
// confirmation -> idempotent execution. Roles come from the verified session and are re-checked by the database;
// identities, preparers and payload hashes are never taken from the request. No provider is commissioned: until an
// approved adapter is registered, synchronization answers ACCOUNTING_PROVIDER_NOT_COMMISSIONED and reports no counts.

const SYNC_STAFF_ROLES: readonly string[] = ['accountant', 'reviewer', 'senior_reviewer', 'admin', 'administrator', 'super_admin', 'super_administrator'];
const SYNC_REVIEWER_ROLES: readonly string[] = ['reviewer', 'senior_reviewer', 'admin', 'administrator', 'super_admin', 'super_administrator'];
const SYNC_CLIENT_ROLES: readonly string[] = ['client'];
const SYNC_IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,128}$/;
const SYNC_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYNC_HASH = /^[a-f0-9]{64}$/;

type SyncRequestContext = { scope: AccountingSyncScope; actor: string };
function syncContext(req: AuthenticatedRequest, res: Response, roles: readonly string[]): SyncRequestContext | null {
  res.setHeader('Cache-Control', 'no-store');
  const user = req.user!;
  if (!roles.includes(user.role)) {
    db.logSecurityEvent({ eventType: 'ACCOUNTING_SYNC_ROLE_DENIED', ipAddress: req.ip || 'unknown', userId: user.id, resourceType: 'accounting_sync',
      authorizationResult: 'denied', requestId: randomUUID(), details: `Role ${user.role} refused for ${req.method} ${req.path}.`, severity: 'warning' });
    res.status(403).json({ code: 'ACCOUNTING_SYNC_ROLE_DENIED', error: 'ACCOUNTING_SYNC_ROLE_DENIED' });
    return null;
  }
  const provider = (req.method === 'GET' ? req.query.provider : req.body?.provider) ?? 'QUICKBOOKS';
  if (!isAccountingProviderName(provider)) { res.status(400).json({ code: 'ACCOUNTING_SYNC_INPUT_INVALID', error: 'ACCOUNTING_SYNC_INPUT_INVALID' }); return null; }
  const { tenantId, clientId } = req.authorizedClientContext!;
  return { scope: { tenantId, clientId, provider }, actor: user.id };
}
function syncStore(res: Response) {
  const accountingStore = selectAccountingSyncStore();
  if (!accountingStore) res.status(503).json({ code: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE', error: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE' });
  return accountingStore;
}
function syncFail(res: Response, error: unknown) {
  if (error instanceof AccountingSyncError) return res.status(error.status).json({ code: error.code, error: error.code });
  return res.status(503).json({ code: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE', error: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE' });
}
const syncInvalid = (res: Response) => res.status(400).json({ code: 'ACCOUNTING_SYNC_INPUT_INVALID', error: 'ACCOUNTING_SYNC_INPUT_INVALID' });
const notCommissioned = (res: Response, provider: string) =>
  res.status(503).json({ success: false, code: 'ACCOUNTING_PROVIDER_NOT_COMMISSIONED', error: 'ACCOUNTING_PROVIDER_NOT_COMMISSIONED', provider, readOnly: true });
/** Response for a replayed or finished execution; never reports a write that was not confirmed by the provider. */
function executionResponse(res: Response, execution: SyncExecution, synthetic: boolean) {
  const body = { execution: { ...execution, entryIds: undefined }, synthetic };
  switch (execution.status) {
    case 'COMMITTED': return res.status(200).json({ success: true, ...body });
    case 'FAILED': return res.status(422).json({ success: false, code: 'ACCOUNTING_PROVIDER_REJECTED', error: execution.errorCode || 'ACCOUNTING_PROVIDER_REJECTED', ...body });
    case 'OUTCOME_UNKNOWN': return res.status(202).json({ success: false, code: 'RECONCILIATION_REQUIRED', error: 'RECONCILIATION_REQUIRED', ...body });
    default: return res.status(409).json({ success: false, code: 'ACCOUNTING_WRITE_IN_PROGRESS', error: 'ACCOUNTING_WRITE_IN_PROGRESS', ...body });
  }
}

bookkeepingRouter.get('/sync/state', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, [...SYNC_CLIENT_ROLES, ...SYNC_STAFF_ROLES]); if (!ctx) return;
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try {
    const state = await accountingStore.readState(ctx.scope, ctx.actor);
    const adapter = accountingProvider(ctx.scope.provider);
    return res.json({ ...state, readOnly: true, providerCommissioned: adapter !== null, synthetic: adapter?.synthetic ?? false });
  } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/read-only', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_STAFF_ROLES); if (!ctx) return;
  const adapter = accountingProvider(ctx.scope.provider);
  if (!adapter) return notCommissioned(res, ctx.scope.provider);
  try {
    const result = await adapter.readOnlySync({ tenantId: ctx.scope.tenantId, clientId: ctx.scope.clientId });
    if (!Number.isSafeInteger(result?.accounts) || result.accounts < 0 || !Number.isSafeInteger(result?.transactions) || result.transactions < 0) throw new Error('INVALID_PROVIDER_RESULT');
    return res.json({ success: true, provider: ctx.scope.provider, readOnly: true, syncedAccounts: result.accounts, syncedTransactions: result.transactions, synthetic: adapter.synthetic });
  } catch {
    return res.status(502).json({ success: false, code: 'ACCOUNTING_PROVIDER_UNAVAILABLE', error: 'ACCOUNTING_PROVIDER_UNAVAILABLE', provider: ctx.scope.provider, readOnly: true });
  }
});

bookkeepingRouter.post('/sync/write-authorize/client', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_CLIENT_ROLES); if (!ctx) return;
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try { return res.json({ authorization: await accountingStore.clientAuthorize(ctx.scope, ctx.actor) }); } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/write-authorize/accountant', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_STAFF_ROLES); if (!ctx) return;
  const ids = req.body?.journalEntryIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every(id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(id))) return syncInvalid(res);
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try { return res.json({ authorization: await accountingStore.prepare(ctx.scope, ctx.actor, ids) }); } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/write-authorize/reviewer', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_REVIEWER_ROLES); if (!ctx) return;
  // The preparer is read from the stored preparation; any caller-supplied accountantUid is ignored.
  const { authorizationId, payloadHash, evidenceVersion } = req.body ?? {};
  if (typeof authorizationId !== 'string' || !SYNC_UUID.test(authorizationId) || typeof payloadHash !== 'string' || !SYNC_HASH.test(payloadHash)
    || !Number.isSafeInteger(evidenceVersion) || evidenceVersion < 1) return syncInvalid(res);
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try { return res.json({ authorization: await accountingStore.approve(ctx.scope, ctx.actor, { authorizationId, payloadHash, evidenceVersion }) }); } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/write-authorize/confirm', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_REVIEWER_ROLES); if (!ctx) return;
  const { authorizationId, confirmationPhrase } = req.body ?? {};
  if (typeof authorizationId !== 'string' || !SYNC_UUID.test(authorizationId) || typeof confirmationPhrase !== 'string' || confirmationPhrase.length > 64) return syncInvalid(res);
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try { return res.json({ authorization: await accountingStore.confirm(ctx.scope, ctx.actor, { authorizationId, confirmationPhrase }) }); } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/write-authorize/cancel', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, [...SYNC_CLIENT_ROLES, ...SYNC_STAFF_ROLES]); if (!ctx) return;
  const { authorizationId, reason } = req.body ?? {};
  if (typeof authorizationId !== 'string' || !SYNC_UUID.test(authorizationId) || typeof reason !== 'string' || reason.length > 500) return syncInvalid(res);
  const accountingStore = syncStore(res); if (!accountingStore) return;
  try { return res.json({ authorization: await accountingStore.cancel(ctx.scope, ctx.actor, { authorizationId, reason }) }); } catch (error) { return syncFail(res, error); }
});

bookkeepingRouter.post('/sync/write-commit', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_REVIEWER_ROLES); if (!ctx) return;
  // Financial writes require a caller-generated Idempotency-Key header; the server never invents one.
  const idempotencyKey = req.get('idempotency-key');
  if (typeof idempotencyKey !== 'string' || !SYNC_IDEMPOTENCY_KEY.test(idempotencyKey)) return res.status(400).json({ code: 'IDEMPOTENCY_KEY_REQUIRED', error: 'IDEMPOTENCY_KEY_REQUIRED' });
  const { authorizationId, payloadHash } = req.body ?? {};
  if (typeof authorizationId !== 'string' || !SYNC_UUID.test(authorizationId) || typeof payloadHash !== 'string' || !SYNC_HASH.test(payloadHash)) return syncInvalid(res);
  // Checked before the store is touched, so an uncommissioned provider never consumes a confirmed authorization.
  const adapter = accountingProvider(ctx.scope.provider);
  if (!adapter) return notCommissioned(res, ctx.scope.provider);
  const accountingStore = syncStore(res); if (!accountingStore) return;
  let execution: SyncExecution;
  try { execution = await accountingStore.beginWrite(ctx.scope, ctx.actor, { authorizationId, payloadHash, idempotencyKey }); } catch (error) { return syncFail(res, error); }
  if (execution.replayed) return executionResponse(res, execution, adapter.synthetic);
  // The PENDING execution is durable before the provider is contacted.
  const providerScope = { tenantId: ctx.scope.tenantId, clientId: ctx.scope.clientId };
  let outcome: { outcome: 'COMMITTED'; providerReference: string; committedCount: number } | { outcome: 'FAILED'; errorCode: string } | { outcome: 'OUTCOME_UNKNOWN'; errorCode: string };
  try {
    const result = await adapter.writeEntries(providerScope, { providerIdempotencyKey: providerIdempotencyKey(execution.executionId), entryIds: execution.entryIds ?? [] });
    if (result?.outcome === 'COMMITTED' && typeof result.providerReference === 'string' && result.providerReference.length >= 1 && result.providerReference.length <= 256
      && Number.isSafeInteger(result.committedCount) && result.committedCount >= 0) outcome = result;
    else if (result?.outcome === 'REJECTED') outcome = { outcome: 'FAILED', errorCode: /^[A-Z_]{3,64}$/.test(String(result.code)) ? result.code : 'PROVIDER_REJECTED' };
    else outcome = { outcome: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_RESULT_UNRECOGNIZED' };
  } catch (error) {
    // Timeouts, resets and server errors after sending leave the outcome unknown: reconcile, never re-send.
    outcome = { outcome: 'OUTCOME_UNKNOWN', errorCode: error instanceof AmbiguousProviderOutcomeError && /^[A-Z_]{3,64}$/.test(error.reason) ? error.reason : 'PROVIDER_OUTCOME_UNKNOWN' };
  }
  try {
    const finished = await accountingStore.finishWrite(ctx.scope, ctx.actor, { executionId: execution.executionId, ...outcome });
    return executionResponse(res, { ...finished, replayed: false }, adapter.synthetic);
  } catch {
    // The provider outcome could not be recorded; the PENDING lease expires into OUTCOME_UNKNOWN for reconciliation.
    return executionResponse(res, { ...execution, status: 'OUTCOME_UNKNOWN', errorCode: 'OUTCOME_NOT_RECORDED', replayed: false }, adapter.synthetic);
  }
});

bookkeepingRouter.post('/sync/write-reconcile', async (req: AuthenticatedRequest, res: Response) => {
  const ctx = syncContext(req, res, SYNC_REVIEWER_ROLES); if (!ctx) return;
  const { executionId } = req.body ?? {};
  if (typeof executionId !== 'string' || !SYNC_UUID.test(executionId)) return syncInvalid(res);
  const adapter = accountingProvider(ctx.scope.provider);
  if (!adapter?.lookupWrite) return res.status(503).json({ code: 'ACCOUNTING_RECONCILIATION_UNAVAILABLE', error: 'ACCOUNTING_RECONCILIATION_UNAVAILABLE' });
  const accountingStore = syncStore(res); if (!accountingStore) return;
  let found;
  try { found = await adapter.lookupWrite({ tenantId: ctx.scope.tenantId, clientId: ctx.scope.clientId }, providerIdempotencyKey(executionId)); }
  catch { return res.status(502).json({ code: 'ACCOUNTING_PROVIDER_UNAVAILABLE', error: 'ACCOUNTING_PROVIDER_UNAVAILABLE' }); }
  try {
    const reconciled = found.found
      ? await accountingStore.reconcile(ctx.scope, ctx.actor, { executionId, outcome: 'COMMITTED', providerReference: found.providerReference, committedCount: found.committedCount })
      : await accountingStore.reconcile(ctx.scope, ctx.actor, { executionId, outcome: 'FAILED' });
    return executionResponse(res, reconciled, adapter.synthetic);
  } catch (error) { return syncFail(res, error); }
});
