# TAXGUARD AI — Master Recovery 4.1 Integration Evidence Bundle

- Generated: 2026-12-03T06:30:49.508Z
- Source Checkpoint Files: 0 (109826702 bytes)
- Manifest Root SHA-256: `60579dbbdf9f5d011435b00745cf96779e94a9a058a7aebd8071e82413ce4661`
- Total API Routes Implemented: 152
- Frontend Service Modules Audited: 34 (Proxy placeholders: 0)
- Reconciled PostgreSQL Tables: 38 (RLS enabled: 12, Append-only immutable triggers: 2)
- Canonical SQL Migrations Cataloged: 0 (+ 0 rollback files, production migrations applied: false)
- AI Workforce: 61 canonical identities (60 specialized handlers verified; A39 strictly reserved fail-closed 503)

## 18-Stage Canonical Workflow Traceability

| Stage | Label | Primary Route(s) | Durable Tables | Control Gate |
|---|---|---|---|---|
| 1 | Onboard | `POST /api/onboarding/submit & POST /api/cases` | `taxguard_onboarding_dossiers, taxguard_cases` | IRC §7216 + Engagement Signed |
| 2 | Collect | `POST /api/vault/documents & POST /api/stage2/w2-reconciliation` | `taxguard_documents, taxguard_document_requirements, taxguard_w2_reconciliations` | SHA-256 + Clean-Scan Metadata |
| 3 | Validate | `POST /api/stage3/validate` | `taxguard_stage3_validations` | Completeness & W-2/W-2C Reconciliation |
| 4 | Record | `POST /api/ledger/entries & POST /api/ledger/entries/:entryId/post` | `taxguard_ledger_accounts, taxguard_ledger_entries, taxguard_ledger_lines` | Posted Balanced Ledger or Individual Attestation |
| 5 | Reconcile | `GET /api/ledger/trial-balance & POST /api/ledger/periods/:periodId/close` | `taxguard_ledger_periods` | Balanced Trial Balance (Debits === Credits) |
| 6 | Adjust & Review | `POST /api/book-to-tax & POST /api/cases/:caseId/stages/advance` | `taxguard_book_to_tax_items, taxguard_case_stage_events` | Independent Reviewer (Maker-Checker) |
| 7 | Calculate | `POST /api/tax-engine/calculate` | `taxguard_tax_calculations` | Deterministic 2025 Brackets + SHA-256 Lineage |
| 8 | Draft Return | `GET /api/tax-engine/cases/:caseId/calculations` | `taxguard_tax_calculations` | Draft Return Lineage Verification |
| 9 | Diagnostics & Prepare | `POST /api/ai-workforce/agents/A31/execute` | `taxguard_ai_workforce_advisories` | Zero Critical Diagnostics |
| 10 | QC & Final Review | `POST /api/reviewer/cases/:caseId/decision & POST /api/tax-engine/calculations/:calcId/final-authorize` | `taxguard_reviewer_decisions` | Independent CPA/Reviewer (Maker-Checker) |
| 11 | Sign | `POST /api/cases/:caseId/stages/advance (Stage 11)` | `taxguard_case_stage_events` | External E-Sign Fail-Closed 503 OR Human manualWetSignatureVerified |
| 12 | File | `POST /api/tax-engine/calculations/:calcId/transmit-efile` | `taxguard_case_stage_events` | PERMANENTLY FAIL-CLOSED 503 EXTERNAL_PROVIDER_UNCONFIGURED (IRS MeF) |
| 13 | Acknowledge | `POST /api/cases/:caseId/stages/advance` | `taxguard_case_stage_events` | Post-Filing Acceptance Tracking |
| 14 | Resolve Notices / Rejections | `POST /api/ai-workforce/agents/A40/execute & A41` | `taxguard_ai_workforce_advisories` | A39 Strictly Reserved Fail-Closed 503 |
| 15 | Deliver & Bill | `POST /api/billing/invoices & POST /api/billing/invoices/:invoiceId/issue` | `taxguard_billing_invoices` | Live Payment Capture Fail-Closed 503 |
| 16 | Archive | `POST /api/cases/:caseId/archive` | `taxguard_archive_packages` | 7-Year Retention Manifest SHA-256 |
| 17 | Renewal Plan | `POST /api/cases/:caseId/renew` | `taxguard_renewals` | Carry-Forward Item Verification |
| 18 | Repeat / Carry-Forward | `POST /api/cases/:caseId/renew` | `taxguard_cases, taxguard_renewals` | Next-Tax-Year Case Provisioning |

## Remaining External Dependencies (Fail-Closed)

- Hosted Supabase Auth & PostgreSQL (VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL) — fail-closed 503 until configured.
- Private Object Storage Signed URLs (Supabase Storage / S3) — fail-closed 503 EXTERNAL_PROVIDER_UNCONFIGURED.
- IRS MeF / State E-File Transmission (Stage 12) — permanently fail-closed 503 pending EFIN & owner commissioning.
- Live Payment Processor (Stripe / ACH capture) — permanently fail-closed 503 pending owner commissioning.
- External E-Signature Provider (Stage 11) — fail-closed 503 unless human manualWetSignatureVerified attestation is recorded.
- Private OCR & Private AI Model Runtime — fail-closed unless explicitly commissioned by owner.
- Agent A39 — permanently reserved and fail-closed 503 AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION.

## Known Integration Conflicts

- Workspace import has no .git directory; npm run security:secrets (which invokes git ls-files) exits 128 and must be supplemented by filesystem secret scan until merged into canonical GitHub repository.
- Historical 1,807 / 6,051 test claims from upstream GitHub repository are not present in this AI Studio workspace import; 84 genuine PostgreSQL/HTTP/unit tests across 5 suites now verify all WP01–WP08 controls.
- Playwright Chromium binary availability depends on host environment; headless browser specs require hosted CI/staging runner with installed Playwright browsers.
