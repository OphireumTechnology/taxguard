# 3. Remaining gaps (MR39)

**17 gaps are open. None can be closed by programming alone.** The full list with owner, action and acceptance rule is `gap-register.csv`.

| Id | Priority | Gap | Waits for |
| --- | --- | --- | --- |
| R1 | P0 | Two Google API keys are public in Git history | Owner |
| R2 | P1 | D13: authoritative database not decided | Owner |
| R3 | P1 | 20 production route groups closed | Owner |
| R4 | P1 | No production functions for filing, acknowledgment, notices, renewal and rollover | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | Owner |
| R6 | P1 | No staging, no provider, no outside security test | Owner |
| R7 | P1 | 2025 tax figures not confirmed | CPA |
| R8 | P2 | Super administrator console is closed in production | Owner |
| R9 | P2 | No function changes a member role | Owner |
| R10 | P2 | Dependabot and code scanning are off | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | Owner and counsel |
| R12 | P2 | Recording a reviewed extraction as a fact has no button and no production function | Engineering, after the owner |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | Owner |
| R14 | P3 | A production server with development settings still starts | Owner |
| R15 | P3 | The browser test runner accepts only a local server | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | Owner, then engineering |
| R17 | P2 | Clients can register without an invitation | Owner |

## Smaller known limits

| Limit | Effect |
| --- | --- |
| Two open reconciliations for one account are possible | Owner decides (decision 9) |
| Report history covers ledger reports | Practice, billing and case reports are calculated when opened, not stored |
| The accounting sync screen cannot be opened | It needs a provider; its functions are tested in the database only |
| 17 production routes are not used by a screen | They read data that other screens also show, or are operator tasks such as account reconciliation. `POST /api/ai-governance/evaluate`, `GET /api/audit-center/events/:eventId`, `POST /api/auth/admin-recovery-request`, `POST /api/auth/admin/reconcile-accounts/execute`, `POST /api/auth/admin/reconcile-accounts/preview`, `GET /api/billing/clients/:clientId/invoices`, `GET /api/bookkeeping/reconciliations`, `GET /api/cases/report`, `GET /api/client-portal/me/workflow`, `GET /api/stage-two-three/questionnaire/:taxYear`, `GET /api/stage-two-three/requests/:taxYear`, `GET /api/stage-two-three/requirements/:taxYear`, `GET /api/super-admin/dashboards`, `GET /api/tax-engine/cases/:caseId/evidence-trace`, `GET /api/tax-engine/cases/:caseId/returns/stage-facts`, `GET /api/tax-engine/returns/:returnVersionId/signature-packages`, `GET /api/vault/requests/review-queue` |
| Many older screens stay in the repository but no page opens them | They are kept on purpose and are not in the production build |
