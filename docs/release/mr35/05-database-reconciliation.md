# 5. Database reconciliation report (MR35, D13)

## How this was produced

| | |
| --- | --- |
| Command | `SCHEMA_RECONCILIATION_OUT=<file> npx vitest run -c vitest.db.config.ts src/tests-db/schemaReconciliation.db.test.ts` |
| Commit | `956a95dc` (test added in `6e50c300`) |
| Result | 1 test passed |
| Evidence | `docs/release/mr35/evidence/schema-reconciliation.json` and `scratchpad/logs/mr35-schema-reconciliation.log` |

The test starts a disposable embedded PostgreSQL 17. It builds the Supabase schema from the repository migrations, in execution order, into one database. It builds the local schema with `ensureSchema` into a second database. Then it reads both catalogues: tables, RLS flags, columns and types, nullability, indexes, constraints, triggers, and functions with their argument signatures and SECURITY DEFINER. **Nothing hosted was read or changed.** The hosted catalogue is unknown until the owner grants read access.

## Totals

| | Local (`ensureSchema`) | Supabase migrations |
| --- | --- | --- |
| Tables | 53 | 196 |
| Columns | 665 | 2,578 |
| Indexes | 73 | 446 |
| Constraints | 192 | 1,231 |
| Triggers | 0 | 145 |
| Functions (RPC) | 5 | 542 (429 SECURITY DEFINER) |
| Tables with RLS enabled | **0** | **196 (all)** |

**30 tables share a name.** The directive quoted 29; the catalogue gives 30. **Every one of the 30 differs** in columns, types or keys, so no shared table can be treated as the same table. **No function signature is shared.** 23 tables exist only locally.

## Shared tables

| Table | Same-name columns | Local-only columns | Supabase-only columns | Type differences | Nullability differences | Primary key | RLS (local / Supabase) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `taxguard_accounting_periods` | 7 | 4 | 8 | 3 | 0 | PRIMARY KEY (period_id) / PRIMARY KEY (id) | off / on |
| `taxguard_appointments` | 11 | 6 | 12 | 9 | 1 | PRIMARY KEY (appointment_id) / PRIMARY KEY (tenant_id, appointment_id) | off / on |
| `taxguard_approvals` | 6 | 9 | 13 | 3 | 1 | PRIMARY KEY (approval_id) / PRIMARY KEY (id) | off / on |
| `taxguard_audit_log` | 5 | 8 | 5 | 5 | 0 | PRIMARY KEY (event_id) / PRIMARY KEY (id) | off / on |
| `taxguard_clients` | 6 | 13 | 9 | 4 | 1 | PRIMARY KEY (client_id) / PRIMARY KEY (id) | off / on |
| `taxguard_consultation_requests` | 6 | 3 | 17 | 5 | 0 | PRIMARY KEY (reference) / PRIMARY KEY (tenant_id, request_id) | off / on |
| `taxguard_documents` | 18 | 6 | 11 | 12 | 4 | PRIMARY KEY (document_id, version) / PRIMARY KEY (id) | off / on |
| `taxguard_durable_jobs` | 14 | 3 | 13 | 7 | 0 | PRIMARY KEY (job_id) / PRIMARY KEY (id) | off / on |
| `taxguard_engagements` | 6 | 5 | 8 | 4 | 1 | PRIMARY KEY (engagement_id) / PRIMARY KEY (id) | off / on |
| `taxguard_filing_packages` | 4 | 11 | 16 | 2 | 0 | PRIMARY KEY (package_id) / PRIMARY KEY (id) | off / on |
| `taxguard_identities` | 4 | 11 | 2 | 2 | 0 | PRIMARY KEY (id) / PRIMARY KEY (id) | off / on |
| `taxguard_invoice_credits` | 10 | 1 | 1 | 7 | 0 | PRIMARY KEY (credit_id) / PRIMARY KEY (id) | off / on |
| `taxguard_invoice_lines` | 8 | 1 | 3 | 4 | 2 | PRIMARY KEY (line_id) / PRIMARY KEY (id) | off / on |
| `taxguard_invoice_payments` | 8 | 2 | 5 | 5 | 0 | PRIMARY KEY (payment_id) / PRIMARY KEY (id) | off / on |
| `taxguard_invoice_refunds` | 6 | 1 | 5 | 4 | 0 | PRIMARY KEY (refund_id) / PRIMARY KEY (id) | off / on |
| `taxguard_invoices` | 15 | 1 | 14 | 9 | 1 | PRIMARY KEY (invoice_id) / PRIMARY KEY (id) | off / on |
| `taxguard_journal_entries` | 6 | 11 | 15 | 3 | 0 | PRIMARY KEY (entry_id) / PRIMARY KEY (id) | off / on |
| `taxguard_legal_matters` | 15 | 2 | 8 | 12 | 0 | PRIMARY KEY (matter_id) / PRIMARY KEY (tenant_id, matter_id) | off / on |
| `taxguard_monitoring_items` | 9 | 9 | 8 | 6 | 0 | PRIMARY KEY (item_id) / PRIMARY KEY (id) | off / on |
| `taxguard_notification_preferences` | 0 | 5 | 8 | 0 | 0 | PRIMARY KEY (client_id, category) / PRIMARY KEY (id) | off / on |
| `taxguard_notifications` | 6 | 7 | 12 | 4 | 0 | PRIMARY KEY (notification_id) / PRIMARY KEY (id) | off / on |
| `taxguard_onboarding_dossiers` | 4 | 8 | 8 | 0 | 0 | PRIMARY KEY (client_id) / PRIMARY KEY (dossier_id) | off / on |
| `taxguard_planning_scenarios` | 3 | 10 | 4 | 1 | 1 | PRIMARY KEY (scenario_id) / PRIMARY KEY (id) | off / on |
| `taxguard_reassignment_requests` | 7 | 1 | 5 | 6 | 0 | PRIMARY KEY (request_id) / PRIMARY KEY (tenant_id, request_id) | off / on |
| `taxguard_reconciliations` | 5 | 15 | 4 | 4 | 0 | PRIMARY KEY (reconciliation_id) / PRIMARY KEY (id) | off / on |
| `taxguard_sessions` | 2 | 13 | 7 | 1 | 0 | PRIMARY KEY (session_id) / PRIMARY KEY (id) | off / on |
| `taxguard_signature_packages` | 4 | 14 | 13 | 3 | 0 | PRIMARY KEY (package_id) / PRIMARY KEY (id) | off / on |
| `taxguard_staff_invitations` | 12 | 0 | 3 | 9 | 0 | PRIMARY KEY (id) / PRIMARY KEY (id) | off / on |
| `taxguard_tax_years` | 6 | 2 | 2 | 4 | 0 | PRIMARY KEY (id) / PRIMARY KEY (id) | off / on |
| `taxguard_tenants` | 2 | 5 | 3 | 1 | 0 | PRIMARY KEY (tenant_id) / PRIMARY KEY (id) | off / on |

The full column, type, nullability, constraint, index and trigger lists for each table are in the evidence JSON.

## Local-only tables (23)

`taxguard_ai_decisions`, `taxguard_ai_executions`, `taxguard_ai_kill_switches`, `taxguard_ai_security_events`, `taxguard_annual_rollovers`, `taxguard_billing_catalog`, `taxguard_career_applications`, `taxguard_checklist_templates`, `taxguard_coa_accounts`, `taxguard_comm_messages`, `taxguard_comm_threads`, `taxguard_document_requests`, `taxguard_evidence_extractions`, `taxguard_idempotency_keys`, `taxguard_journal_lines`, `taxguard_professional_reviews`, `taxguard_renewals`, `taxguard_reviewed_facts`, `taxguard_staff_recovery_requests`, `taxguard_sync_authorizations`, `taxguard_tax_calculations`, `taxguard_workflow_cases`, `taxguard_workflow_stage_events`.

## Proposal (needs the owner's decision D13)

**Supabase is the authoritative schema; the local PostgreSQL application is a development model only.** The reasons are in `docs/release/mr34/database-reconciliation.md`, and the figures above add to them. Supabase enforces RLS on every table. The local schema has no RLS, no triggers and five functions, so it depends entirely on route code. Production (`productionApp.ts`) already serves only Supabase-backed routes. The boundary smoke test confirms that the local routes are unreachable in production.

### Migration approach (non-destructive)

1. **No change to existing tables or data.** The local schema is never migrated into Supabase, and no shared table is altered to match it. Local databases hold synthetic data only, so they have nothing to preserve.
2. Any local-only behaviour that production needs is ported as a **new, additive** Supabase proposal (`CREATE ... IF NOT EXISTS`, RLS enabled, service-role-only RPCs). Each proposal gets a rollback in `docs/proposed-migrations/rollback/` and goes through the release candidate check.
   - The MR34 shared rate limit proposal `20261221090000_taxguard_shared_rate_limits.sql` already follows this pattern.
   - Candidates: the intake and questionnaire rules, and the signature and e-file contracts (MR34). Their local tests describe the behaviour to port.
3. **Data preservation for hosted tables:** take a backup and record a fingerprint before each batch (`docs/release/mr35/12-staging-deployment-plan.md` sections 4–5). Rollbacks of additive proposals drop only what the proposal created. A rollback that would remove data needs a separate owner approval.

**Not written in MR35:** ported proposals for the 23 local-only tables. Mapping each of them to an existing Supabase design, a port, or a retirement depends on decision D13. Writing them before that decision would be speculative schema.

## Validation

- **Disposable databases:** the comparison above, and the database suite (`npm run test:db`), which builds the Supabase migrations into embedded PostgreSQL. Results are in report 10.
- **RLS:** all 196 tables in the migration-built database have RLS enabled (the test asserts it).
- **Tenant isolation and role permissions:** `functionAccessInventory`, `phase10Security`, `engagementScopedAccess`, `clientDocumentConfidentiality`, `documentRequestScope`, `practiceClientDetailScope` and `ledgerYearScope` in `src/tests-db`.

## Approvals required

- **D13:** Supabase authoritative (yes or no).
- Read-only access to the hosted database, for a fingerprint comparison.
- Approval per migration batch, applied first to a staging project. **No hosted migration has been run.**
