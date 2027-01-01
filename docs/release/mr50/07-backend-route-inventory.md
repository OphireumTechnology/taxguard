# 7. Addresses of the server

| Class | Addresses |
| --- | --- |
| Kept only in memory: refused in production | 145 |
| Stored in the database | 44 |
| Stored in the database, closed until its migration is approved | 30 |
| State of the system | 14 |
| Retired | 13 |
| Stores nothing | 3 |
| Needs a provider: refused | 1 |

"Refused" means that production answers "not available" instead of keeping data in memory. Nothing was opened to raise a number.

## Groups without a complete replacement

| Group | State | What is missing |
| --- | --- | --- |
| case-authority-review-decisions | Partly replaced | Case-level approval is the reviewer attestation on advance (only the independent assigned reviewer, never the preparer, with the stage checklist confirmed and a version check) and return for correction is the case return (reviewer or manager, never the preparer, reason 10-500 characters, later stages relocked, audited). The legacy separate corrections text becomes part of that reason. Approving a return is QC plus final authorization, which fails closed until the owner sets the QC and authorization policies. |
| case-authority-review-workspace | Partly replaced | The workspace is read from the durable case, vault, tax-engine and book-to-tax routes rather than one snapshot. Stage 04 records, Stage 05 reconciliations and the legacy provenance list have no durable read until the reviewed-fact and ledger adapters exist. |
| case-authority-review-action | Partly replaced | Review actions on conclusions, returns, documents and book-to-tax workpapers are durable, each under its own independent-review rule. Actions on Stage 04 records and Stage 05 reconciliations have no durable target until those adapters exist. |
| case-authority-review-queue | Partly replaced | The cases queue with role=reviewer lists only cases where the actor is the live assigned reviewer (managers see the tenant), flagging cases awaiting a reviewer attestation with deadline and open-task counts; the tax-engine and vault queues list returns, QC and documents awaiting review. Rows do not carry the legacy highRisk and openExceptions flags: risk and blocking diagnostics are read per case from the tax-engine risk and diagnostics routes. |
| case-authority-case-stages | Partly replaced | Stage moves go through the cases router (advance, return, hold) under its stage evidence rules. Stage evaluation and transition here are retired (D1). Invalidation, activation and free-form case updates have no durable route. |
| case-authority-documents | Partly replaced | Scanning runs through the development-only scan callback router with no scanner commissioned. There is no separate release step: the vault releases a document by independent staff review. |
| case-authority-evidence | Partly replaced | Evidence is held as vault documents and cited calculation inputs, traced from conclusions; there is no separate evidence record to create. |
| case-authority-records | **Nothing yet** | The Stage 04 authoritative record operation and duplicate resolution have no durable route; they need the reviewed-fact adapter and an authorized record operation (STAGE-04-PRODUCT). |
| case-authority-reconciliations | Partly replaced | Reconciliation is the durable ledger's, which waits for the ledger switch (proposal 024). Case-level reconciliation runs have no route of their own. |
| case-authority-exceptions | Partly replaced | Blocking findings are durable diagnostics with acknowledgement. Free-form exceptions and Stage 14 notice resolutions have no durable route. |
| case-authority-workpapers | Partly replaced | Workpapers are book-to-tax workpapers with independent review. General case workpapers have no durable route. |
| case-authority-returns | Partly replaced | The tax-engine routes replace them under independent review, QC and final authorization. Final authorization fails closed until the owner's QC and authorization policies are set. |
| case-authority-signatures | Partly replaced | The signature package is prepared without signing. Signing and signature events need an e-signature provider and the owner's e-signature policy. |
| case-authority-filing-feedback | Partly replaced | Letters from tax offices are recorded by staff. Transmission, acknowledgements and electronic feedback need an authorized transmitter and providers; production filing is not activated. |
| case-authority-monitoring | Partly replaced | Letters with their due dates are watched, and practice deadlines cover other dates. Status and SLA monitoring need verified providers and an SLA policy. |
| case-authority-planning | **Nothing yet** | Stage 08 planning needs reviewed facts, authoritative rules and an approved advisory policy. |
| case-authority-renewal-repeat | Partly replaced | The renewal opens next year once as a draft engagement; carried items stay proposals until a second person decides. New terms and consent follow the usual engagement steps; a consent policy of the owner is still open. |
| case-authority-archive-reports | Partly replaced | The seal lists the files of a case with checksums and shows later changes; GET and POST /api/cases/:caseId/file-bytes compare the stored files themselves. Archiving and deletion need the owner's retention policy. Report generation and artifact retrieval have no durable route. |
| case-authority-ai-review | **Nothing yet** | No AI agent is commissioned; AI review on a case waits for commissioning under the governance controls. |
| case-authority-onboarding | Partly replaced | The durable Stage 01 router covers the client questionnaire, submission and review. Equivalence with the legacy provisioning flow was not reviewed route by route. |
| operations-requests | Partly replaced | The durable requests are per engagement and tax year: clarification and amendment requests in the mounted collection router, document requests in the vault. Signature and payment requests have no request equivalent; signature packages and invoices carry that work. |
| operations-notifications | Partly replaced | The vault covers client notifications and preferences, and the practice router staff task-assignment notifications. Staff-triggered free-text dispatch is staff messaging and waits on the owner's general-record policy; staff notification preferences have no durable store; e-mail and SMS are not commissioned. |
| operations-analytics | Partly replaced | The practice summary reports cases by stage (including Stages 11 and 12), open, overdue and ready-for-review tasks, document requests and receivables; the escalation view counts deadlines by level; the client detail is the per-client view. The summary reports active clients (Block 96). Paid revenue (billing, Codex Phase 15) is not reproduced. The in-memory bookkeeping backlog was always 0. |
| operations-rollover | Partly replaced | Adding a tax year and opening the next year of a case are the durable actions. Nothing is carried forward automatically. |
| operations-search | Partly replaced | The practice search covers clients, cases, tasks and document requests, each by the actor's existing access rule. Invoices are not searched: the billing functions are redefined by Codex's Phase 15 work. |
| operations-retention-archive | Partly replaced | Verification compares the recorded checksums with a seal of the server, not with a hash the caller supplies. Retention periods and legal holds are owner policy and have no durable store. |
| operations-client-service | **Nothing yet** | No durable client service views exist. The operations role may call only these four routes, and what client records it may see (tenant-wide or by assignment) is not decided. |
| operations-manager-dashboard | Partly replaced | The practice summary and the escalation view are the durable reads; the dashboard's own layout of those figures is not reproduced. |
| operations-payment-webhook | **Nothing yet** | No payment provider is commissioned, so there is no durable webhook. |
| bookkeeping-without-durable-adapter | Partly replaced | The book-to-tax router covers book-to-tax mapping. Document matching has no durable route. Accounting-provider sync write authorization has a durable store (proposal 20261203000000, owner review pending) but no commissioned provider, and stays refused here. |
| profile-amendments | **Nothing yet** | Only ordinary contact fields are durable. Amendments are for sensitive identity fields (legal name, SSN, TIN, EIN, ITIN, date of birth, taxpayer type, entity classification, authorized representative); approving them depends on an identity verification policy (which fields need which evidence) that is not approved. |
| stage-two-reconciliation | Partly replaced | The vault tracks required documents as staff-created document requests and lists the outstanding ones. The in-memory engine derives requirements from questionnaire answers and matches evidence to them; that derivation is tax content and is not reproduced durably. |

Machine-readable: `docs/development/production-route-inventory.json`. A test compares it with the running server.
