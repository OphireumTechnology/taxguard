# Accounting sync: durable write authorization and idempotent execution (DEF-014 – DEF-018)

Status: implemented on `recovery/accounting-security-pr92` (based on PR #92, `895600b`). Proposal
`20261203000000_taxguard_accounting_sync_authorization.sql` **requires owner review** and has not been applied to any
hosted environment. No accounting provider is commissioned; live QuickBooks/Xero synchronization stays disabled.

## Defects repaired

| ID | Defect (before) | Repair |
|----|-----------------|--------|
| DEF-014 | `executeWriteBack` replayed results from an in-memory map keyed only by the idempotency key, before any tenant or authorization check: another tenant reusing a key received the first tenant's result. The "durable" idempotency service was itself process memory. | Executions live in `taxguard_accounting_sync_executions`, unique on `(tenant_id, client_id, provider, operation, idempotency_key)`. `taxguard_accounting_sync_begin_write` validates tenant, client and reviewer authority **before** it looks up or replays a key. |
| DEF-015 | `/sync/write-commit` and `/sync/read-only` invented `commit_${Date.now()}` / `sync_${Date.now()}` keys, so retries were never deduplicated. | `/sync/write-commit` requires an `Idempotency-Key` header matching `^[A-Za-z0-9_.:-]{8,128}$`; missing or invalid → `400 IDEMPOTENCY_KEY_REQUIRED`. No server-generated or body fallback. Each key is bound to its scope and a request fingerprint (`sha256(authorizationId | payloadHash)`); reuse with a different request → `409 ACCOUNTING_IDEMPOTENCY_CONFLICT`. A `PENDING` execution is committed before the provider is called. |
| DEF-016 | The reviewer stage compared the reviewer with a caller-supplied `accountantUid`. | The database records the authenticated preparer, payload hash (computed in SQL from the sorted entry ids) and evidence version at preparation. Approval reads the stored preparer, requires the exact `payloadHash` and `evidenceVersion` (`409 ACCOUNTING_WRITE_EVIDENCE_STALE` otherwise) and refuses the preparer (`403 MAKER_CHECKER_VIOLATION`), also enforced by CHECK constraints. Re-preparation clears approval. Any `accountantUid`/`preparerUid` in the body is ignored. |
| DEF-017 | Any authenticated role could record client authorization or accountant preparation. | Route role checks from the verified session (`403 ACCOUNTING_SYNC_ROLE_DENIED`, security event recorded), re-checked in the database against `taxguard_clients.owner_uid`, active `taxguard_members` role and active `taxguard_staff_assignments` (the durable ledger's staff matrix). |
| DEF-018 | Read-only sync reported 38 accounts / 142 transactions with no provider. | Counts come only from a registered provider adapter. With none: `503 ACCOUNTING_PROVIDER_NOT_COMMISSIONED`. Synthetic adapters are labelled `synthetic: true` and refused in production. |

Ambiguous provider outcomes (timeout, reset, unrecognized response, or an outcome that could not be recorded) become
`OUTCOME_UNKNOWN`; a `PENDING` execution older than its lease (120 s) also becomes `OUTCOME_UNKNOWN` on the next
retry. Unknown outcomes are **never re-sent**; they are resolved by `/sync/write-reconcile`, which looks the write up
at the provider by the deterministic provider idempotency key `taxguard-<executionId>`.

## Roles

| Operation | Route | Session roles | Database check |
|-----------|-------|---------------|----------------|
| Status | `GET /api/bookkeeping/sync/state` | `client`, staff | owning client, or assigned active staff |
| Read-only sync | `POST /sync/read-only` | staff | provider adapter only (no store) |
| Client authorization | `POST /sync/write-authorize/client` | `client` | `owner_uid` of the client |
| Preparation | `POST /sync/write-authorize/accountant` | staff | assigned active staff |
| Approval | `POST /sync/write-authorize/reviewer` | reviewer roles | assigned reviewer, not the preparer |
| Confirmation | `POST /sync/write-authorize/confirm` | reviewer roles | assigned reviewer, not the preparer |
| Cancellation | `POST /sync/write-authorize/cancel` | `client`, staff | owning client or assigned staff; before execution only |
| Execution | `POST /sync/write-commit` | reviewer roles | assigned reviewer, not the preparer |
| Reconciliation | `POST /sync/write-reconcile` | reviewer roles | assigned reviewer |

Staff = `accountant`, `reviewer`, `senior_reviewer`, `admin`, `administrator`, `super_admin`, `super_administrator`.
Reviewer roles = staff without `accountant`. Recruiters are refused by the router. Staff send `clientId` (body, or
query for GET); clients are scoped to their own client by the session. Tenant always comes from the session.

## API contract

All responses are `Cache-Control: no-store`. Errors are `{ code, error }`. `provider` is `QUICKBOOKS` (default) or `XERO`.

- `GET /sync/state?clientId=…&provider=…` → `200 { provider, authorization | null, execution | null, readOnly: true, providerCommissioned, synthetic }`
- `POST /sync/read-only { clientId, provider }` → `200 { success: true, provider, readOnly: true, syncedAccounts, syncedTransactions, synthetic }`
  | `503 { success: false, code: ACCOUNTING_PROVIDER_NOT_COMMISSIONED, provider, readOnly: true }` | `502 ACCOUNTING_PROVIDER_UNAVAILABLE`.
  An `idempotencyKey` in the body is ignored (read-only has no side effect).
- `POST /sync/write-authorize/client { provider }` → `200 { authorization }` (re-authorizing returns the open authorization with `replayed: true`).
- `POST /sync/write-authorize/accountant { clientId, provider, journalEntryIds: string[1..500] }` → `200 { authorization }` with `payloadHash`, `evidenceVersion`, `preparedBy`.
- `POST /sync/write-authorize/reviewer { clientId, provider, authorizationId, payloadHash, evidenceVersion }` → `200 { authorization }`.
- `POST /sync/write-authorize/confirm { clientId, provider, authorizationId, confirmationPhrase: "CONFIRM_WRITE_TO_LEDGER" }` → `200 { authorization }`.
- `POST /sync/write-authorize/cancel { clientId, provider, authorizationId, reason (5–500 chars) }` → `200 { authorization }`.
- `POST /sync/write-commit` header `Idempotency-Key`, body `{ clientId, provider, authorizationId, payloadHash }` →
  - `200 { success: true, execution: { status: COMMITTED, providerReference, committedEntriesCount, replayed }, synthetic }`
  - `202 { success: false, code: RECONCILIATION_REQUIRED, execution: { status: OUTCOME_UNKNOWN } }`
  - `409 ACCOUNTING_WRITE_IN_PROGRESS` (same key, still within its lease), `422 ACCOUNTING_PROVIDER_REJECTED`
  - `400 IDEMPOTENCY_KEY_REQUIRED`, `409 ACCOUNTING_IDEMPOTENCY_CONFLICT | ACCOUNTING_WRITE_AUTHORIZATION_CONSUMED | ACCOUNTING_WRITE_PIPELINE_INCOMPLETE | ACCOUNTING_WRITE_EVIDENCE_STALE`
  - `503 ACCOUNTING_PROVIDER_NOT_COMMISSIONED` (checked first; the authorization is not consumed) | `ACCOUNTING_SYNC_STORE_UNAVAILABLE`
- `POST /sync/write-reconcile { clientId, provider, executionId }` → `200` (COMMITTED) | `422` (FAILED, not found at provider) | `503 ACCOUNTING_RECONCILIATION_UNAVAILABLE`.

### Bookkeeping idempotency key (integration contract)

`bookkeepingService.newIdempotencyKey()` stays synchronous and browser-generated (`ui-<uuid>`, 39 characters, which
matches the server pattern). No backend key endpoint is needed or provided. The browser must send it as the
`Idempotency-Key` header on every financial write: journal posting and reversal (already), and `/sync/write-commit`.
Generate one key per user intent and reuse it for retries of that intent; generate a new key only for a new intent.

## Configuration

`TAXGUARD_ACCOUNTING_SYNC_STORE=durable` (with the Supabase service configuration) selects the durable store, after
the proposal is applied to that environment. Without it every write-pipeline route and `/sync/state` answer
`503 ACCOUNTING_SYNC_STORE_UNAVAILABLE`; there is no in-memory fallback, in development either. The protected
production Supabase project is refused outside production (same guard as the durable ledger).

## Tests

- `src/tests/accountingSyncAuthorization.test.ts` (PGlite, 23 tests): database roles, maker-checker, stale evidence,
  cross-tenant and cross-client keys, retries, conflicts, consumption, restart lease expiry, reconciliation, audit
  integrity, table and function privileges.
- `src/tests/accountingSyncHttp.test.ts` (HTTP, 20 tests): route roles, spoofed identity fields, missing/invalid keys,
  no fabricated counts, uncommissioned and unavailable providers, concurrent duplicates, rejection, ambiguous outcomes,
  unrecorded outcomes, reconciliation, cross-tenant keys.
- `src/tests-db/accountingSyncConcurrency.db.test.ts` (disposable PostgreSQL, full composition, replay-idempotency
  check): eight connections racing on one key; two tenants racing on a shared key; unique constraint.

## Remaining

- Owner review and application of the proposal; approved QuickBooks/Xero adapters (credentials, sandbox, provider
  idempotency confirmation); production enablement remains a separate decision.
- `AccountingView.tsx` (frontend) shows "Xero Organization linked" after a timer without any server call and
  fires client authorization without reading the response; it should call `/sync/state` and report refusals.
- The development-only client resolver matches client ids across tenants in process memory and refuses staff of a
  second tenant using the same client id (fail closed; production uses session grants).
