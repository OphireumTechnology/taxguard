# TaxGuard AI · Development atlas

**Destria Tax Services LLC · 14 December 2026 · Integration and acceptance in progress**

A client can move through 18 designed stages. The key release question is whether a single authorized case can traverse those stages with persistent records and independent decisions. That proof is still open.

[System](#system) · [Client journey](#client-journey) · [AI workforce](#ai-workforce) · [Evidence](#evidence) · [Release checklist](#release-checklist)

## System

![Portal, access, business services and storage layers](system.svg)

| Area | Source coverage | Acceptance still needed |
|---|---|---|
| Public website | Destria branding, services, inquiry forms, careers, consultation, appointment and portal entry | Mobile, accessibility, delivery and redirects |
| [Client portal](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/components/portal) | Registration, identity wizard, organizer, jurisdiction, prior years, status, documents, requests, notifications, advisor messages, signature packages and appointments | Authenticated continuity, recovery and strict client isolation |
| [Staff workspace](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/components/workspace) | Assigned cases, intake, workpapers, evidence, exceptions, review and tax workflows | Assignment changes and independent decisions |
| [Practice and super administration](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/components/admin) | Workloads, search, queues, staff access, MFA recovery, sessions, audit, AI matrix, evaluations, commissioning and emergency stop | Role boundaries, revocation and real operational telemetry |
| Accounting | Classification, balanced journal proposals, adjustments, reconciliation, statements and book-to-tax bridge | Posting, concurrency, tax-year separation and retries |
| Billing and practice | Invoice completeness, refunds, payment comparisons, consultation rooms, messages, deadlines and renewal | Authorized provider transactions and delivery records |
| Security | Tenant and case checks, private records, evidence versions, session controls, maker-checker separation and audit | Negative tests across profiles, files, messages, reports, returns and storage |

React, TypeScript and Vite support the interfaces. Node and Express expose [business routes](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/server/routes). The intended hosting stack uses GitHub Pages, Railway and Supabase for frontend, API, PostgreSQL, authentication and storage. Google Document AI, Ollama and Resend are integration targets. Verify each live connection independently.

[Production application](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/server/productionApp.ts) mounts the workforce router and durable workflow reads. Verify `/api/live-workflow/state`, `/api/live-workflow/eligibility` and `/api/case-authority/client-onboarding/workflow`. The earlier synthetic registration and isolation rehearsal was rolled back. Repeat against a persistent isolated database.

## Client journey

![18 numbered stages from onboarding to renewal and repeat](journey.svg)

| Stage | Development scope | Proof to collect |
|---|---|---|
| 1 · Onboard | Identity and organizer | Persisted onboarding |
| 2 · Collect | Requirements, uploads and OCR | Private storage and provider failures |
| 3 · Validate | Evidence and duplicate indicators | A10 reviewer decision |
| 4 · Record | Ledger proposals | Authorized posting |
| 5 · Reconcile | Balance and transaction differences | Matched ledger totals |
| 6 · Review | Independent exceptions review | Distinct reviewer identity |
| 7 · Report | Statements and workpapers | Report to ledger tie-out |
| 8 · Plan | Planning scenarios | Verified assumptions |
| 9 · Prepare | Tax worksheets and diagnostics | Supported year and form fixtures |
| 10 · Approve | Professional disposition | Decision reread |
| 11 · Sign | Signature packages | Authorized provider receipt |
| 12 · File | Filing preparation | Submission controls |
| 13 · Feedback | Government response interface | Owner decision for A39 |
| 14 · Resolve | Corrections and amendments | Correction trace |
| 15 · Monitor | Deadlines and alerts | Delivery records |
| 16 · Archive | Document integrity and retention | Restore rehearsal |
| 17 · Renew | Engagement renewal | Renewal consent |
| 18 · Repeat | Prior-year continuity | New-year scope isolation |

### Collection and accounting

```mermaid
flowchart TD
 A["Private upload"] --> B["Safety and classification"]
 B --> C["Extract and validate"]
 C --> D{"Evidence accepted?"}
 D -->|No| E["Request correction"]
 E --> A
 D -->|Yes| F["Match requirement"]
 F --> G["Check missing documents and exit gate"]
```

Collection includes a requirement manifest, prior-year context, matching, exception views and collection reports. Test local, cloud and fail-safe processing with synthetic files.

```mermaid
flowchart TD
 A["Classify transactions"] --> B["Propose journal"]
 B --> C{"Independent approval?"}
 C -->|Correct| B
 C -->|Approved| D["Authorized ledger entry"]
 D --> E["Reconcile balances"]
 E --> F["Financial statements"]
 F --> G["Book-to-tax adjustments"]
 G --> H["Tax workpapers"]
```

## AI workforce

![Case selection through independent decision](review.svg)

**61 positions · 60 assigned · 1 reserved.** The following is a design inventory. Handler presence, local testing, hosted integration and commissioning are separate states. Deterministic calculations do not require a generative model.

[Functional design](https://github.com/OphireumTechnology/taxguard/blob/82d7b1b6abf7b323d672f80c22952188c8cad657/docs/development/ai-workforce-functional-design.md) · [Handlers](https://github.com/OphireumTechnology/taxguard/tree/5c854bf188a9f415660515dfa863b88176e5ce75/src/server/ai/workforce/batches) · [Dispatcher](https://github.com/OphireumTechnology/taxguard/tree/5c854bf188a9f415660515dfa863b88176e5ce75/src/server/ai/workforce/WorkforceDispatcher.ts) · [Case panel](https://github.com/OphireumTechnology/taxguard/tree/5c854bf188a9f415660515dfa863b88176e5ce75/src/components/workspace/CaseAiWorkforcePanel.tsx)

### A10 hosted acceptance

Use one to ten authorized synthetic metadata records. Submit distinct records with matching hashes. Capture the advisory ID, evidence fingerprint, version pins and job ID. Have a different assigned reviewer record a reasoned decision. Reread it, replay the request, and verify one effective decision. Refuse stale evidence, self-review, unassigned reviewers and wrong-tenant access. Attach redacted audit IDs and timestamps. A duplicate indicator warrants review and does not establish fraud.

Under `/api/ai-workforce`, inspect [the router](https://github.com/OphireumTechnology/taxguard/tree/5c854bf188a9f415660515dfa863b88176e5ce75/src/server/routes/ai-workforce.routes.ts) for GET matrix, POST agents/:agentId/execute, POST a10/jobs, POST a10/jobs/:jobId/process, GET cases/:caseId/advisories and POST advisories/:advisoryId/decisions.

### Recent review work

| Area | Implemented in review | Limit or next proof |
|---|---|---|
| A17–A19 | Authority review, federal comparison, state adjustments and residency checks | Verify jurisdiction coverage |
| A20–A21 | Entity elections, officer compensation, income subtotals, self-employment screening | Verify election and income evidence |
| A22 | State and local limits, mortgage and gift candidates | Confirm substantiation and eligibility |
| A23 | Child and other dependent credit screening and phaseouts | Verify liability limits and refundable credits separately |
| A24 | Adjusted basis, first-year alternatives, retained assumptions and approval checks | Enhanced comparison limited to supported 2025 five-year assets |
| A25 | Annual wages and withholding, quarterly register variances, missing periods and pinned evidence | Hosted payroll review |
| A26 | Exact installments, prior payments, missing inputs and proposal restrictions | Regular 2025 individual estimates only. Dedicated worksheet pending |
| A27–A60 | Planning, returns, quality control, practice operations and governance handlers | Expand and verify individually. A39 remains unassigned |

### Foundation and documents

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A00 | Supervisor / Orchestrator Agent | 01–18 · AI Control Center / case task | Validated job intent, current stage and approved route catalog | Route allowlisted work and correlate child outcomes | Case-scoped run summary with blocked routes and reason codes | Yes (material) |
| A01 | Client Onboarding Agent | 01 · Client portal / onboarding review | Submitted checklist, consent receipts and contact-completeness flags | Identify unfinished onboarding requirements | Staff checklist and portal prompt draft | Staff |
| A02 | Identity Verification Agent | 01 · Staff onboarding review | Scoped identity verification status and exception codes | Compare evidence consistency and flag discrepancies | Restricted decision referral without identity secrets or approval | Staff |
| A03 | Engagement Agent | 01 · Engagements / after intake | Approved service catalog, intake facts and engagement status | Propose engagement type, tax years and workflow requirements | Draft engagement checklist for staff | Staff |
| A04 | Tax Organizer Agent | 01–02 · Client organizer / questionnaire step | Scoped organizer answers and applicable question catalog | Select follow-up questions for incomplete or conflicting answers | Reviewable organizer question set | Preparer |
| A05 | Document Intake Agent | 02 · Vault / incoming upload event | Upload metadata, request link and quarantine status | Check document intake completeness and queue eligibility | Intake disposition proposal with reason codes | Staff |
| A06 | Document Classification Agent | 02–03 · Collection / released document | Released content or OCR snippet, approved document taxonomy | Suggest document family and subtype | Classification proposal with confidence and evidence reference | Reviewer |
| A07 | OCR Extraction Agent | 02–03 · Vault / approved extraction request | Eligible released file reference and approved OCR tool | Extract allowed fields into an isolated staging record | Structured field candidates with source page anchors | Reviewer |
| A08 | Document Validation Agent | 03 · Validate / extraction review | Staged fields and exact released source version | Compare field values and source anchors, flag mismatches | Validation findings without marking data verified | Reviewer |
| A09 | Missing Document Agent | 02 · Collection / manifest refresh | Current scoped Stage Two requirement IDs, levels and statuses | Distinguish missing evidence, pending review and correction | Requirement-level findings with manifest version | Staff |
| A10 | Duplicate/Fraud Indicator Agent | 03 · Validate / selected evidence | One to ten selected authorized document metadata records | Compare hashes across distinct document records | Duplicate-group count and review referral | Assigned independent case reviewer for advisory disposition |
| A11 | Evidence Agent | 02–06 · Case evidence / when linking a finding | Document versions, verification status and workpaper references | Propose traceable links between evidence and requirements | Evidence chain draft with missing or stale sources | Preparer |

### Accounting

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A12 | Bookkeeping Agent | 04 · Bookkeeping / imported transactions | Scoped ledger staging rows and chart of accounts | Suggest account classification for uncategorized rows | Coded transaction proposals with rationale | Accountant |
| A13 | Reconciliation Agent | 05 · Reconciliation / period close | Scoped statement and ledger rows with match keys | Identify unmatched entries and balance differences | Reconciliation exceptions and candidate matches | Accountant |
| A14 | Journal Entry Agent | 04–05 · Journal entry review | Approved account catalog, ledger exceptions and evidence | Propose balanced entries for supported adjustments | Debit/credit draft with references and explicit posting gate | Accountant |
| A15 | Financial Statement Agent | 07 · Financial reports / finalized period snapshot | Reviewed trial balance and statement snapshots | Explain variances and cross-statement inconsistencies | Reported findings linked to statement lines | Accountant |
| A16 | Book-to-Tax Agent | 08–09 · Book-to-tax / bridge review | Reviewed books, adjustment evidence and approved tax mapping | Suggest permanent and temporary book-to-tax bridge items | Adjustment proposal showing provenance and reconciliation effect | Tax professional |

### Tax preparation

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A17 | Tax Research Agent | 08–09 · Tax research workspace | Approved versioned authorities and redacted research facts | Retrieve applicable sources and flag uncertain applicability | Cited research memo with jurisdiction and effective date | CPA/EA |
| A18 | Federal Tax Agent | 09 · Federal return preparation | Verified case facts and approved federal rule set | Produce treatment alternatives and identify federal issues | Federal position proposal with citations and supporting facts | Preparer/CPA |
| A19 | State Tax Agent | 09 · State return preparation | Verified jurisdiction facts and approved state rules | Identify jurisdiction obligations and state adjustments | State issue checklist and reviewable treatment proposal | Preparer/CPA |
| A20 | Entity Tax Agent | 08–09 · Entity return workspace | Verified entity classification, elections and approved rules | Analyze entity-specific treatment and missing elections | Entity issue proposal tied to return family | CPA/EA |
| A21 | Individual Tax Agent | 09 · Individual return workspace | Verified individual facts and approved return rules | Identify individual return issues and unresolved inputs | Individual return review checklist and cited findings | Preparer |
| A22 | Deduction Agent | 09 · Deduction worksheet | Verified expense evidence and approved eligibility rules | Propose eligible deductions and flag missing substantiation | Deduction candidates with disallowance reasons | Preparer |
| A23 | Credit Agent | 09 · Credit worksheet | Verified qualifying facts, approved credit parameters and carryovers | Screen credits and flag phaseouts or missing inputs | Credit candidates with deterministic engine references | Preparer |
| A24 | Depreciation Agent | 09 · Asset and depreciation worksheet | Verified asset facts, elections and approved depreciation rules | Compare applicable depreciation treatments | Asset treatment options with engine calculation references | Preparer |
| A25 | Payroll Tax Agent | 08–09 · Payroll review | Scoped payroll summaries and approved rules | Compare reported wages and withholding for inconsistencies | Payroll issue report with affected periods | Professional |
| A26 | Estimated Tax Agent | 08–09 · Estimated tax worksheet | Approved case totals, prior payments and deterministic calculator | Produce an estimate schedule and identify data gaps | Payment schedule proposal with assumptions | Professional |
| A27 | Tax Planning Agent | 08 · Planning / what-if workspace | Approved baseline, isolated scenario inputs and calculator | Compare scenarios under a stated rule set | Scenario report with assumptions and side-by-side totals | CPA/EA |
| A28 | Tax Calculation Verification Agent | 09–10 · Calculation verification | Approved input snapshot, engine version and outputs | Compare reproducible results and flag mismatches | Verification findings with input and rule references | Reviewer |
| A29 | Return Preparation Agent | 09 · Return assembly | Verified tax facts, case approvals and selected form set | Identify required return components and assembly gaps | Draft return assembly checklist and handoff dependencies | Preparer |
| A30 | Form Mapping Agent | 09 · Form mapping | Verified fields, form schema and approved line mappings | Propose field-to-line mappings and unresolved values | Staged mapping diff with schema and evidence versions | Preparer |
| A31 | Return Diagnostics Agent | 09–10 · Return diagnostics | Draft return snapshot, diagnostic rules and workpapers | Run consistency and completeness checks | Diagnostic findings grouped by severity and blocking status | Reviewer |

### Review and filing

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A32 | Exception Agent | 06, 10, 14 · Exceptions / failed check | Scoped failing rule, affected task and assignment metadata | Suggest exception category, owner and next step | Exception draft with evidence and proposed route | Reviewer |
| A33 | Risk & Materiality Agent | 06, 10 · Risk review | Scoped risk signals and approved scoring thresholds | Explain material risk and request review for outliers | Risk assessment with rationale and source references | CPA/EA |
| A34 | Reviewer Agent | 06, 10 · Reviewer workspace | Case-scoped evidence completeness counts and allowed workflow status | Identify review questions and evidence gaps | Advisory reviewer checklist and evidence references | Human reviewer |
| A35 | Quality-Control Agent | 10 · Final quality-control queue | Reviewed return version, QC rules and open exceptions | Run independent final checklist and flag unresolved items | QC report for CPA/EA decision | CPA/EA |
| A36 | Signature Readiness Agent | 11 · Signature readiness | Approved return version, consent and signature package metadata | Check prerequisite and package freshness | Signature readiness checklist | Staff |
| A37 | Filing Readiness Agent | 12 · Filing readiness | Signed package status, authorization and validation metadata | Check required filing prerequisites and unresolved blockers | Filing readiness report for authorized filer | Authorized filer |
| A38 | Filing Agent | 12 · Filing handoff | Approved package metadata and readiness outcome | Prepare a handoff checklist for the authorized filer | Draft submission handoff with required approvals | Explicit authorization |
| A39 | Government Response Agent | 13 · Government feedback (reserved) | No access until the owner approves a responsibility and review gate | Keep handler and route unassigned | Owner decision required | Unassigned |
| A40 | Rejection Resolution Agent | 13–14 · Rejected filing work queue | Verified rejection codes and approved return snapshot | Explain likely cause and propose correction steps | Correction plan for preparer review | Preparer |
| A41 | Tax Notice Agent | 13–14 · Tax notice workspace | Released notice metadata and approved notice categories | Classify notice and identify required follow-up | Restricted notice summary with proposed deadlines | CPA/EA |
| A42 | Amendment Agent | 14 · Amendment workspace | Original filing version, new evidence and approved procedure | Identify amendment prerequisites and changed items | Amendment comparison and workflow proposal | CPA/EA |

### Practice operations

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A43 | Client Communication Agent | 02, 14–17 · Staff communication center | Approved templates, scoped status and recipient role | Prepare a case update or reminder for review | Message draft and recipient confirmation checklist | Staff |
| A44 | Appointment Agent | 01, 15 · Calendar and appointment workspace | Authorized free/busy slots and appointment requirements | Propose available appointment times | Booking options for staff/client confirmation | Staff / client |
| A45 | Task Agent | 01–18 · Work queue / event rule | Scoped workflow events, task catalog and assignment rules | Draft a task or suggest an owner and due date | Task proposal with provenance and deduplication key | Policy-controlled |
| A46 | Deadline Agent | 15 · Deadline monitoring | Approved filing/payment calendar, verified jurisdiction and case status | Flag upcoming or overdue obligations | Deadline alert draft with source and date assumptions | Staff |
| A47 | Billing Agent | 15 · Billing workspace | Scoped engagement terms, approved charges and invoice status | Suggest invoice line items and flag billing discrepancies | Invoice draft or exception referral | Authorized staff |
| A48 | Payment Reconciliation Agent | 05, 15 · Payment reconciliation | Scoped settled payment metadata and invoice balances | Suggest payment-to-invoice matches and discrepancies | Reconciliation proposal for accounting | Accounting |
| A49 | Archive Agent | 16 · Archive checklist | Final return, evidence retention and case completeness metadata | Check archive prerequisites and retention category | Archive checklist and unresolved items | Staff |
| A50 | Renewal Agent | 17–18 · Renewal workspace | Eligible prior engagement metadata and current service catalog | Draft renewal checklist for client confirmation | Proposed next-year engagement and prerequisites | Staff |

### Governance

| ID | Agent | Workflow | Inputs | Responsibility | Output | Reviewer |
|---|---|---|---|---|---|---|
| A51 | Audit Trail Agent | Admin · Audit Center / scheduled check | Scoped append-only audit event metadata and expected event model | Flag gaps or unexpected event sequences | Compliance investigation referral with event references | Compliance |
| A52 | Compliance Agent | Admin · Compliance review | Approved workflow policy and scoped case control evidence | Compare case decisions against policy | Compliance findings and remediation draft | Compliance officer |
| A53 | Privacy Agent | Admin · Privacy review | Data classification metadata, approved handling policy and redacted event samples | Flag unexpected retention, export or disclosure | Restricted privacy finding with minimal evidence | Security/compliance |
| A54 | Security Agent | Admin · Security review | Approved security telemetry and tenant-scoped incident metadata | Flag suspicious sign-in and access patterns | Incident triage alert for security staff | Security/admin |
| A55 | Access-Control Agent | Admin · Access review | Role and grant inventories, assignment metadata and approved policy tests | Flag privilege drift and unexpected access grants | Access review report for administrator approval | Admin |
| A56 | AI Governance Agent | Admin · AI Control Center | Registry, model and prompt versions, utilization and audit metadata | Flag configuration drift and usage outside approved limits | Governance alert and change proposal | Admin/compliance |
| A57 | Hallucination/Verification Agent | 06, 10, Admin · AI proposal review | Proposal claims, approved sources and cited evidence references | Identify unsupported or stale claims | Claim-by-claim verification findings | Human review |
| A58 | System Health Agent | Admin · Operations health | Redacted API, database and worker health metrics | Detect degraded service and growing queue age | Incident summary with observed indicators | Admin |
| A59 | Provider Integration Agent | Admin · Provider integrations | Approved integration status and redacted provider telemetry | Identify provider availability and configuration gaps | Integration incident or remediation recommendation | Admin |
| A60 | Practice Intelligence Agent | Admin · Practice dashboard | Authorized aggregate workload, SLA and review metrics | Surface bottlenecks by work group and period | Management dashboard insights and staffing proposals | Management |

## Evidence

| Snapshot | Observed scope |
|---|---|
| [Main](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src) | 310 component, 312 server, 38 service and 14 hook TypeScript/TSX files |
| [Tests](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/tests) · [Database](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/tests-db) · [End to end](https://github.com/OphireumTechnology/taxguard/tree/2a63192bdf294de1d1508c0b366cffff1d3fdf93/src/tests-e2e) | 198, 75 and 30 TypeScript/TSX files respectively, including helpers. These are inventory counts. |
| [Application recovery](https://github.com/OphireumTechnology/taxguard/commit/552badcc540c158fcec6ff83aba717269317ee53) | 177 files differ from the main snapshot. Reconcile before integration. |
| [Workforce review](https://github.com/OphireumTechnology/taxguard/tree/5c854bf188a9f415660515dfa863b88176e5ce75/src) | 24 files changed against main, 5,067 lines added and 604 removed |
| Local synthetic workforce run | 7 files, 1,222 tests passed, 0 failures in 7.84 seconds. No hosted database or browser certification. |

Run `node_modules/.bin/vitest run src/tests/aiWorkforce*test.ts` on the reviewed workforce revision. Coverage includes roles, tenant scope, malformed input, evidence freshness, retries, provider failure, emergency stops, audit and human decisions. Earlier Chromium execution was blocked by a missing executable. No workflow results were returned for the inspected main, A10 or A26 heads. Check [Actions](https://github.com/OphireumTechnology/taxguard/actions) before release.

### Development history

| Revision | Local workforce passes |
|---|---:|
| [A21 panel](https://github.com/OphireumTechnology/taxguard/commit/50002d0c883377339c29950bfacf131e570a1ee7) | 1141 |
| [A22 engine](https://github.com/OphireumTechnology/taxguard/commit/2141c9c5ea1656685fd805320565664ba1269a0f) | 1153 |
| [A23 engine](https://github.com/OphireumTechnology/taxguard/commit/7f076a7d00310044313e48813e0ec425f66c167d) | 1165 |
| [A23 panel](https://github.com/OphireumTechnology/taxguard/commit/9ee0677c958057b314f007addfb21f3b7f2ae750) | 1173 |
| [A24 engine](https://github.com/OphireumTechnology/taxguard/commit/38c77445cc911f8f6c56fc0588f2e314ad035aeb) | 1186 |
| [A24 approval](https://github.com/OphireumTechnology/taxguard/commit/8264fb11d7e61450078809e5a08b0cd715d5b682) | 1189 |
| [A25 engine](https://github.com/OphireumTechnology/taxguard/commit/01a15507e0628815b64b51a167d79350ae7bbacc) | 1200 |
| [A25 panel](https://github.com/OphireumTechnology/taxguard/commit/1474219879afd55f174fd4b8a76878da72a5b908) | 1209 |
| [A26 engine](https://github.com/OphireumTechnology/taxguard/commit/5c854bf188a9f415660515dfa863b88176e5ce75) | 1222 |

### Planning estimates from the December overview

These subjective estimates have no weighted acceptance rubric. Use the checklist below for release decisions. Source implementation 80–85%, integration 65–75%, workforce operational maturity 60–70%, deployment readiness 50–60%.

| Estimate | Areas |
|---|---|
| 95% | Website and branding |
| 90% | Frontend structure, collection, AI architecture |
| 85% | Client, professional and administration portals, authentication, onboarding, security and audit |
| 80% | Super administration, accounting and workflow automation |
| 75% | Tax preparation and billing |
| 70% | Agent functionality and database integration |
| 60% | Provider integration |
| 50% | End-to-end acceptance |
| 45% | Release certification |

## Release checklist

- [ ] Reconcile application recovery and workforce branches. Resolve duplicate route implementations and preserve protected services.
- [ ] Record a clean install, typecheck, build, integration guard and hosted CI links for one candidate SHA.
- [ ] Verify recoverable backup, schema compatibility and isolated PostgreSQL persistence. Resolve proposal approval dependencies before commissioning.
- [ ] Exercise client, staff, reviewer and administrator sessions, recovery, MFA, assignment revocation and mobile navigation.
- [ ] Prove own-case reads, cross-tenant 403 and a controlled 503 during isolated database failure.
- [ ] Trace one synthetic case from registration through onboarding, collection, independent review, ledger and reconciliation. Correlate every event.
- [ ] Complete A10 hosted acceptance with separate actors, reread, retry and negative tests.
- [ ] Verify each assigned agent through its UI and API. Record implementation, integration, hosted acceptance and commissioning separately. Keep A39 reserved.
- [ ] Verify provider delivery, failure handling and safe retries for OCR, storage, email, calendar, signing, payments and filing in authorized environments.
- [ ] Complete access review, load testing, monitoring, restore and rollback rehearsal. Obtain separate release authorization.

For each check record the revision, environment, synthetic case reference, expected and observed result, redacted evidence link and reviewer. Never attach taxpayer records or credentials. Signing, filing, financial actions and access changes require human authorization.
