# 5. Verification evidence (MR38)

All checks ran on one Windows computer with synthetic data, disposable databases and stand-in providers. Two read-only checks of the live site are described in `10-hosted-infrastructure.md`; nothing hosted was changed. Code under test: `348a0bbd511dfceee455838924f52c92687961f6`.

## Final run

| Check | Command | Commit | Seconds | Exit | Tests |
| --- | --- | --- | --- | --- | --- |
| Migration manifest | `node scripts/staging/migration-manifest.mjs` | `80152eec` | 0 | 0 |  |
| Integration guard | `node scripts/integration-guard.mjs` | `80152eec` | 1 | 0 |  |
| Traceability | `node scripts/verify-local-traceability.mjs` | `80152eec` | 1 | 0 |  |
| Branding | `node scripts/verify-branding.mjs` | `80152eec` | 2 | 0 |  |
| Dependency audit | `npm audit --audit-level=high` | `80152eec` | 3 | 0 |  |
| Secret scan | `npm run security:secrets` | `80152eec` | 4 | 0 |  |
| Production build | `npm run build` | `80152eec` | 15 | 0 |  |
| Type checking | `npx tsc --noEmit` | `80152eec` | 39 | 0 |  |
| White-label check | `npm run security:white-label` | `80152eec` | 1 | 0 |  |
| Production boundary | `node scripts/production-boundary-smoke.mjs` | `80152eec` | 4 | 0 |  |
| Unit and HTTP tests | `npx vitest run` | `80152eec` | 312 | 0 | 4,503 passed, 1 skipped |
| Database tests, part 1 | `npx vitest run -c vitest.db.config.ts --shard=1/2` | `80152eec` | 598 | 0 | 241 passed |
| Database tests, part 2 | `npx vitest run -c vitest.db.config.ts --shard=2/2` | `80152eec` | 641 | 0 | 241 passed |
| Release candidate | `npm run staging:migration:release-candidate` | `80152eec` | 23 | 0 |  |
| Authorization replay | `npm run test:db:authorization` | `80152eec` | 717 | 0 |  |
| Browser, provider | `env E2E_PROFILES=provider npm run test:e2e` | `f258661a` | 695 | 0 | 68 passed |
| Browser, super administrator | `env E2E_PROFILES=superadmin npm run test:e2e` | `f258661a` | 57 | 0 | 30 passed |
| Browser, portal audit | `env E2E_PROFILES=audit npm run test:e2e` | `f258661a` | 269 | 0 | 19 passed |
| Browser, default | `env E2E_PROFILES=default npm run test:e2e` | `f258661a` | 1933 | 0 | 157 passed |

The first full run, on `f258661a`, failed two checks: the list of reviewed database functions lacked the two new ones, and the browser code check did not know the new release gate entry. `80152eec` fixes both. It changes one test, one reviewed list and the checksums, and no application code, so the browser suites were not repeated on it. `348a0bbd` adds one database test (sign-out on the final schema), which passes; its file was run on its own.

Portal audit: 480 page visits by role and width, no page errors, no accessibility findings by the automatic check, no sideways scrolling.

The skipped unit test (`workforceBrowser`) needs a browser path. Run on its own with one (`TAXGUARD_TEST_CHROMIUM`), it passed.

## Database authorization (requirement 03.25)

Command: `npm run test:db:authorization`. Before each valid request of a database test, the same request is made as eight people without the right to it, then rolled back. Only the person differs, so a refusal is a decision about that person.

The eight: an unrelated client, an accountant and a reviewer without assignment, operations staff, a client and an administrator of another practice, a disabled administrator, and an unknown person.

| Class | Result |
| --- | --- |
| AUTHORIZED_CONTROL_PASSED | 261 of 281 functions |
| UNAUTHORIZED_ACCESS_DENIED | 16,544 of 17,480 requests refused; 231 functions refused everyone |
| UNAUTHORIZED_MUTATION_DENIED | No outsider changed a row, except where listed below |
| Answered by design | 27 functions, each with its reason in `scripts/release/authorization-report.mjs`; 3 more answered without client data |
| INPUT_VALIDATION_ONLY | 0; these never count as denied |
| NOT_APPLICABLE_WITH_JUSTIFICATION | 20 functions that name no person: server jobs, public forms, session records, self-checks, signed payment events |
| FAILED / NOT_EXECUTED | 0 / 0 |

The exceptions that write: any accountant or reviewer of the practice may draft shared tax rules, templates and sources, which hold no client data and need a second reviewer; a new person may create their own account; the server may record a security event about anyone.

All 281 functions ran in tests: 264 on real PostgreSQL, by its own call counter (`evidence/rpc-coverage.json`), and the other 17 on the in-process PostgreSQL of the unit suite, which that counter does not see.

`functionPrivileges.db.test.ts` also calls all 281 functions as both browser roles. Every call is refused before the function runs, and every function with owner rights has a fixed search path.

Sessions: ended, expired, foreign and weak sessions are refused in `mfaRecoveryCompletion`, `staffSessionManagementHttp` and `uncoveredProductionRpcs`. **Not covered:** a concurrency test for every writing function.

## Staff access under simultaneous use (R5, R8)

Real PostgreSQL over HTTP, eight requests at once (`staffAccessRaces.db.test.ts`): one pending invitation per address, one membership per invitation, one activation; accepting and revoking together ends in one state; the last administrator cannot be removed; a super administrator's view is stored or refused.

## Error answers (D51, D54, D58)

- Business refusals return their code. Anything unexpected returns a fixed text and a reference; the log holds the reference, the error's name and code, never its text.
- Tested over HTTP: broken JSON, too large a body, an unsupported character set, a lost connection, a refused database connection, a database error and provider failures (`mr38ProductionErrors`, `mr38PaymentAndErrors`).

## Payments (D53, D55, D57, D59)

| Rule | Result |
| --- | --- |
| Settled only by a signed provider event that says "paid" | Tested |
| Exact amount and currency, a known and payable invoice, no overpayment | Tested |
| The same payment counted once, whatever event announces it | Tested |
| Staff must state how money was received | Tested |
| Partial payments add up; more than the balance goes to review instead of being booked | Tested |
| Refunds and disputes are stored and listed for a manager until the books agree | Tested |
| Test events are refused in production, and real ones outside it | Tested |
| An event for another practice's invoice cannot move money between practices | Tested |
| Real charges and refunds | None made. No payment provider is connected |

States used: the existing invoice and payment states, plus `NOT_CHARGED` when no provider is connected. Card payment in the client portal stays a labelled sandbox.

## Booking and calendar (D52, D56)

- Bookings no longer carry invented meeting links, event numbers or "synchronized" states.
- The booking and calendar screens repaired in D52 and D56 cannot be opened by any user, and their routes run only on the development server.
- A Google Calendar adapter exists: settings check, sign-in with return check, encrypted tokens, refresh, create, change and cancel, one event per booking, bounded retries. 13 tests against a stand-in. It is off and no route or screen uses it.
- Live sync is **blocked**: it needs an OAuth client and, for storing tokens, D13.

## AI gateways

| Gateway | Timeout | Retry | Cancel | Output check | Circuit breaker |
| --- | --- | --- | --- | --- | --- |
| OpenAI review | 30 s | None | By timeout | Fixed schema | Yes |
| Governed gateway (OpenAI, Gemini, local model) | Per configuration | Only when nothing was sent, bounded | Yes | Fixed schema | Not needed: it refuses to run outside tests |

No repair was needed. No model decides or approves anything; people do.

## Database

| Check | Result |
| --- | --- |
| Tables, functions, triggers | 197, 546, 147; every name used by the server exists |
| Migrations in order | 133 (14 core, 119 proposals); none approved for a hosted database |
| Rollback scripts | 120: 111 generated, 9 by hand. All rehearsed: forward, back, structure and permissions compared, forward again |
| Classes | 59 reversible, 60 reversible in structure only, 1 reversible with a stated limit, 13 need a backup |
| Limits | The 13 oldest core migrations need a backup. A rollback does not undo edits to rows that existed before |

New proposals: `20261224090000` staff assignment (R13), `20261224100000` payment events, `20261224110000` inspection audit (R8).

Backup, server restart and restore of synthetic data: passed, 197 tables, 7,219 rows (`npm run staging:recovery:local`). The check with the `pg_dump` tools did **not** run: it needs PostgreSQL 17 tools and this computer has version 18.

## Pull requests 125 and 126 together

| Check | Result |
| --- | --- |
| Relationship | 126 is built on 125. This work is built on 125 too |
| Text conflicts with this work | Only the generated checksum list, `docs/taxguard-master-traceability.json`. Take either side and recompute |
| Shared files | Tax calculation, workflow storage, settings list, production application. The changes add to each other |
| Meaning | 126 locks a return while it is recalculated or sent; this work checks the input first. Both hold |
| Its failing check | "Production RPC and database coverage" fails on 126 because of D41, fixed here in `4a6bfabe` |
| Combined run (local, never pushed) | Passes. Unit 4,517 and database 482 tests on `11ba2a9a`; browser 274 tests on `4aeaca45`, before the same two list fixes |

Recommended order: update 125 with this work, merge 125, bring 126 up to date with it, let its checks pass, then merge 126. Each merge needs the owner. Pull request 127 is built on 126; with this work it conflicts only in the generated manifests, which must be rebuilt. It was not part of the combined run.

## Deprecation warnings in CI

`punycode` and `url.parse()` are printed by GitHub's `setup-node` action, in its own set-up and clean-up steps. No project package or script prints them, and they do not affect results. Nothing was suppressed. A newer version of the action can be tried in a separate change.

## The client journey

| Step or fault | Where it is tested |
| --- | --- |
| Registration, sign-in, onboarding, document request, upload, review, ledger, preparation, approval | Browser suites `default` and `provider` |
| Final document | Sealed return and locked signature package; sign and file stay closed without providers |
| Refresh, back button, sign-out in another tab, tax-year switch, late answers | `15-phase12c-recovery`, `03-ledger-b2t-cases` |
| Session expiry, several sessions, ended sessions | `08-durable-staff-security`, `masterRecovery71.acceptance` |
| Simultaneous changes and double submission | `concurrency.db`, `invoiceIdempotency.db`, `clientProvisioningConcurrency.db` |
| Upload that breaks off, storage failure | `documentVaultHttp` (new) |
| Failed providers | `mr38ProviderResilience` |
| Wrong stage, wrong client, wrong role | `everyRpcIsolation.db`, the authorization replay, `18-client-confidentiality-sweep` |

This is one journey covered by several suites, not one single recorded run from start to end.
