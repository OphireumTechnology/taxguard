# AI workforce A00–A60 — implementation matrix (MR34 Phase 3)

Status: **every agent is advisory-only and none is commissioned for production.** An agent's output is a proposal for a named human role; no agent posts, files, approves, signs, sends or deletes anything. Production refuses to use a provider until the owner commissions it.

## What the integration did

`review/workforce-a26-20261214` (119 commits) and this branch both changed the A10 duplicate-document pilot after they parted from `main`. It was merged commit by commit, **not** taken wholesale:

| Area | Kept from this branch | Kept from the workforce branch |
| --- | --- | --- |
| Workflow repository | approved-return lock (`RETURN_LOCKED`), assigned reviewer required (`ASSIGNMENT_REQUIRED`), preparer/reviewer from the case row, verified/clean documents only in the filing manifest | row-version checks on hold, resume and stage moves (`ROW_VERSION_CONFLICT`), resume only from hold (`CASE_NOT_ON_HOLD`), SHA-256 check on manifest documents |
| Tax tables | one standard-deduction module for 2024–2026 | the same corrected amounts (both sides agreed), the estimated-tax module |
| A10 pilot | the common `WORKFORCE_DECISION_NOT_PERMITTED` refusal | per-claim tokens so a worker that lost its claim cannot complete the job, replay checks, duplicate-report recomputation from pinned records |
| Dispatcher | — | stage and evidence-list validation, replay must match scope and evidence (`STALE_EVIDENCE_CONFLICT`), A24/A26 approval only when the figures recheck |
| Ledger test | journal entries drafted by the bookkeeper and posted by a different reviewer (D32) | its audit assertion, adapted to the two-person flow |

Nothing that either side added to refuse a request was removed. Every replaced line was checked against its replacement.

## Tests per agent

Every active agent (A00–A38, A40–A60) runs the same 17 contract tests (`src/tests/aiWorkforcePerAgentValidation.test.ts`, `describe.each`):

- advisory-only output, stored as audit evidence; no network call or other write
- refusal of roles outside the agent's list, of unauthenticated, suspended and cross-tenant actors, and of malformed or sensitive input
- evidence required and verified where the agent reads documents; stale evidence blocks a decision; a document revision blocks replay
- the same idempotency key replays instead of creating a second advisory; a failed attempt is stored and not silently rerun
- exactly one decision per advisory
- refusal when a provider is unavailable
- global, per-agent, per-stage and per-tool kill switches, applied to the stage the agent actually runs in
- independent human approval: no self-review, no preparer review, only the listed decisions

A39 is reserved: every role is refused before a provider is consulted, and it has no reviewer and no decision path.

Agents A10–A26 also have the domain tests named in the last column. Cross-agent and HTTP coverage: `aiWorkforceA10Pilot.test.ts` (A10 end to end), `aiWorkforceRoutesAndUi.test.ts` (authenticated routes and staff panels), `aiWorkforceBatches.test.ts`, `workforceBrowser.test.ts`.

## Matrix

| Agent | Batch | Stages | Human reviewer | Decisions offered | Audience | Domain tests |
| --- | --- | --- | --- | --- | --- | --- |
| A00 | 1 | 1–18 | REVIEWER | ACKNOWLEDGE, APPROVE_PROPOSAL, REJECT_PROPOSAL | STAFF_REVIEWER | — |
| A01 | 1 | 1, 2 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, DISMISS | OPERATIONS_STAFF | — |
| A02 | 1 | 1, 2 | REVIEWER | ACKNOWLEDGE, ESCALATE, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A03 | 1 | 1, 2 | REVIEWER | ACKNOWLEDGE, APPROVE_PROPOSAL, REJECT_PROPOSAL | OPERATIONS_STAFF | — |
| A04 | 1 | 2, 3 | PREPARER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, DISMISS | STAFF_PREPARER | — |
| A05 | 1 | 3 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_REVIEWER | — |
| A06 | 1 | 3, 4 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A07 | 1 | 3, 4 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A08 | 1 | 3, 4 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_REVIEWER | — |
| A09 | 1 | 3, 4 | REVIEWER | ACKNOWLEDGE, DISMISS, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A10 | 1 | 3 | PENDING_OWNER_APPROVAL | ACKNOWLEDGE, ESCALATE, DISMISS, RETURN_FOR_CORRECTION | STAFF_REVIEWER | dispatcher evidence attribution |
| A11 | 1 | 3, 4, 5 | PREPARER | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | evidence lineage |
| A12 | 2 | 4, 5, 6 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | ACCOUNTANT | bookkeeping proposals |
| A13 | 2 | 5, 6 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | ACCOUNTANT | statement matching |
| A14 | 2 | 5, 6 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | ACCOUNTANT | journal evidence |
| A15 | 2 | 6, 7 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | ACCOUNTANT | statement checks |
| A16 | 2 | 6, 7, 8 | CPA_EA | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | CPA_EA | bridge reconciliation |
| A17 | 3 | 7, 8, 9, 10 | CPA_EA | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | CPA_EA | submitted authority coverage |
| A18 | 3 | 8, 9, 10 | CPA_EA | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | CPA_EA | base deduction comparison |
| A19 | 3 | 8, 9, 10 | CPA_EA | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | CPA_EA | state jurisdiction review |
| A20 | 3 | 8, 9, 10 | CPA_EA | ACKNOWLEDGE, APPROVE_PROPOSAL, ESCALATE | CPA_EA | reported classifications and election review |
| A21 | 3 | 8, 9, 10 | PREPARER | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | individual income screening |
| A22 | 3 | 8, 9, 10 | PREPARER | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | Schedule A candidate reconciliation |
| A23 | 3 | 8, 9, 10 | PREPARER | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | Schedule 8812 screening; preparer worksheet |
| A24 | 3 | 8, 9, 10 | PREPARER | ACKNOWLEDGE, APPROVE_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | first-year treatment comparison; evidence and approval gate |
| A25 | 3 | 8, 9, 10 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_REVIEWER | payroll reconciliation; payroll worksheet |
| A26 | 3 | 9, 10, 11 | REVIEWER | ACKNOWLEDGE, APPROVE_PROPOSAL, REJECT_PROPOSAL | STAFF_REVIEWER | estimated payment schedule |
| A27 | 3 | 9, 10, 11 | CPA_EA | ACKNOWLEDGE, APPROVE_PROPOSAL, REJECT_PROPOSAL | CPA_EA | — |
| A28 | 3 | 10, 11, 12 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_REVIEWER | — |
| A29 | 3 | 10, 11 | PREPARER | ACKNOWLEDGE, RETURN_FOR_CORRECTION | STAFF_PREPARER | — |
| A30 | 3 | 10, 11 | PREPARER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_PREPARER | — |
| A31 | 3 | 11, 12 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_REVIEWER | — |
| A32 | 4 | 11, 12, 13 | REVIEWER | ACKNOWLEDGE, ESCALATE, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A33 | 4 | 12, 13, 14 | CPA_EA | ACKNOWLEDGE, ESCALATE, RETURN_FOR_CORRECTION | CPA_EA | — |
| A34 | 4 | 12, 13, 14 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, REJECT_PROPOSAL | STAFF_REVIEWER | — |
| A35 | 4 | 14, 15 | CPA_EA | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | CPA_EA | — |
| A36 | 4 | 15, 16 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A37 | 4 | 16, 17 | CPA_EA | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | CPA_EA | — |
| A38 | 4 | 17 | CPA_EA | ACKNOWLEDGE, REJECT_PROPOSAL | CPA_EA | — |
| A39 | 4 | — | UNASSIGNED | none (reserved) | CPA_EA | (reserved) |
| A40 | 4 | 17, 18 | PREPARER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | STAFF_PREPARER | — |
| A41 | 4 | 18 | CPA_EA | ACKNOWLEDGE, ESCALATE, RETURN_FOR_CORRECTION | CPA_EA | — |
| A42 | 4 | 18 | CPA_EA | APPROVE_PROPOSAL, REJECT_PROPOSAL, ESCALATE | CPA_EA | — |
| A43 | 5 | 1, 2, 3, 4, 15, 18 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | CLIENT_DRAFT_FOR_STAFF_APPROVAL | — |
| A44 | 5 | 1, 2, 15, 18 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL | OPERATIONS_STAFF | — |
| A45 | 5 | 1–18 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL | OPERATIONS_STAFF | — |
| A46 | 5 | 1–17 | REVIEWER | ACKNOWLEDGE, ESCALATE | PRACTICE_MANAGER | — |
| A47 | 5 | 2, 15, 18 | REVIEWER | APPROVE_PROPOSAL, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | OPERATIONS_STAFF | — |
| A48 | 5 | 15, 18 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION, ESCALATE | ACCOUNTANT | — |
| A49 | 5 | 18 | REVIEWER | ACKNOWLEDGE, RETURN_FOR_CORRECTION | OPERATIONS_STAFF | — |
| A50 | 5 | 18 | REVIEWER | ACKNOWLEDGE, APPROVE_PROPOSAL, DISMISS | OPERATIONS_STAFF | — |
| A51 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A52 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A53 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A54 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A55 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A56 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A57 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, REJECT_PROPOSAL, RETURN_FOR_CORRECTION | STAFF_REVIEWER | — |
| A58 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A59 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, ESCALATE | COMPLIANCE_SECURITY_ADMIN | — |
| A60 | 6 | 1–18 | REVIEWER | ACKNOWLEDGE, DISMISS | PRACTICE_MANAGER | — |

## Human review of regulated work

- Tax-figure agents (A16–A24, A27) need a CPA/EA or the assigned preparer, and their proposals feed Stage 9–10 work that still passes the Stage 10 maker-checker approval and the approved-return lock.
- A24 and A26 can offer "approve" only when the figures recheck from the pinned evidence; otherwise that option is removed and refused.
- A10 needs owner approval of its reviewer role (`PENDING_OWNER_APPROVAL`) before any reviewer decision is recorded outside the synthetic staging gate.

## Not done (needs the owner)

- Commissioning any model provider, and the specialist policy per agent.
- Domain-specific tests for A00–A09 and A27–A60 beyond the shared contract: they are rule-based advisories today.
- Hosted verification of the workforce tables and kill switches.
