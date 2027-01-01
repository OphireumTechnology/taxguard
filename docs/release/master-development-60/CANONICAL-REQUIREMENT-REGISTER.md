# The one register of requirements

The register is `canonical-requirement-register.json`: 230 requirements, one row each. No row was added, removed or merged. Source: `docs/taxguard-master-traceability.json`.

| Status | Requirements | Meaning |
| --- | --- | --- |
| APPROVAL_BLOCKED | 35 | Waits for a decision of the owner |
| CPA_BLOCKED | 17 | Waits for a CPA |
| IMPLEMENTED_UNVERIFIED | 1 | Built, not fully tested |
| PROVIDER_BLOCKED | 9 | Waits for an outside service |
| VERIFIED_LOCAL | 168 | Every test the row names passed on the tested commit |

| Built | Requirements |
| --- | --- |
| no | 11 |
| part | 21 |
| yes | 198 |

Every row has: components, services, database objects, routes, security controls, tests, browser and hosted evidence, dependencies, approvals, tested commit and acceptance. An empty list means that the source names none.

Antigravity publishes other figures in `docs/release/master-dev-60/`, by a stricter rule of its own. Both start from the same 230 rows. They are not to be mixed.

## Not verified

| Requirement | Status | Built | Why |
| --- | --- | --- | --- |
| AGENT-A03 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A10 | APPROVAL_BLOCKED | yes | Works, but the owner must say who may decide on its results (R34, A10) |
| AGENT-A16 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A17 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A18 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A20 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A21 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A22 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A23 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A24 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A25 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A26 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A34 | APPROVAL_BLOCKED | yes | Works, but the owner must say who may decide on its results (R34, A10) |
| AGENT-A35 | APPROVAL_BLOCKED | yes | Works, but the owner must say who may decide on its results (R34, A10) |
| AGENT-A36 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A37 | APPROVAL_BLOCKED | yes | Works, but the owner must say who may decide on its results (R34, A10) |
| AGENT-A38 | APPROVAL_BLOCKED | yes | Works, but the owner must say who may decide on its results (R34, A10) |
| AGENT-A39 | APPROVAL_BLOCKED | no | Reserved on purpose; only the owner can define it |
| AGENT-A42 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A49 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A52 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| AGENT-A53 | CPA_BLOCKED | yes | The tax law it names must be confirmed by a CPA |
| STAGE-01-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: Nothing known. Waits for: Approved migrations, hosted sign-in (R2, R6) |
| STAGE-02-PRODUCT | PROVIDER_BLOCKED | yes | Missing in software: Nothing known. Waits for: Real virus check and storage (R6) |
| STAGE-03-PRODUCT | PROVIDER_BLOCKED | yes | Missing in software: A provider reads the text; today only a stand-in. Waits for: Text recognition provider (R6) |
| STAGE-04-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: No separate case record; the ledger is the record. Waits for: Switch to the stored ledger (R2) |
| STAGE-05-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: No separate record per case. Waits for: As stage 4 |
| STAGE-06-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: Nothing known. Waits for: D13 (R2) |
| STAGE-07-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: Nothing known. Waits for: D13 (R2) |
| STAGE-08-PRODUCT | APPROVAL_BLOCKED | yes | Missing in software: Nothing known. Waits for: Policy for advice (R11), approved rules (R7) |
| STAGE-09-PRODUCT | CPA_BLOCKED | part | Missing in software: Real rules and forms. The machinery is tested with invented rules only. Waits for: CPA (R7 for 2025, R30 for 2026) |
| STAGE-10-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Nothing known; closed because stage 9 is closed. Waits for: Policies for approval, R3 |
| STAGE-11-PRODUCT | PROVIDER_BLOCKED | part | Missing in software: Signing itself. Waits for: Signature provider (R6) |
| STAGE-12-PRODUCT | PROVIDER_BLOCKED | no | Missing in software: Transmission. Waits for: IRS authorization and transmitter (R4) |
| STAGE-13-PRODUCT | PROVIDER_BLOCKED | part | Missing in software: Electronic answers. Waits for: As stage 12 |
| STAGE-14-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Sending an answer. Waits for: R4 |
| STAGE-15-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Response times. Waits for: Policy (R11) |
| STAGE-16-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Archiving and deletion. Waits for: Storage policy, legal hold (R11) |
| STAGE-17-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Consent of the client in this step. Waits for: Consent policy (R11), R4 |
| STAGE-18-PRODUCT | APPROVAL_BLOCKED | part | Missing in software: Nothing is taken over automatically, on purpose. Waits for: R4 |
| ROLE-CLIENT-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-ACCOUNTANT-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-REVIEWER-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-BOOKKEEPER-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-PRACTICE-MANAGER-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-CLIENT-SERVICE-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-ADMIN-FULL | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| ROLE-BILLING-FINANCE | APPROVAL_BLOCKED | no | The owner has not defined it |
| ROLE-SECURITY-COMPLIANCE | APPROVAL_BLOCKED | no | The owner has not defined it |
| ROLE-EXECUTIVE-OWNER | APPROVAL_BLOCKED | no | The owner has not defined it |
| CONTROL-CONTRACT-C2-CLIENT-MFA-STATUS | IMPLEMENTED_UNVERIFIED | yes | Partial: enrolment of clients needs a policy and a test project |
| CONTROL-CONSENT-POLICY | APPROVAL_BLOCKED | no | The owner has not defined it |
| CONTROL-MATERIAL-WRITE | APPROVAL_BLOCKED | no | The owner has not defined it |
| CONTROL-DURABILITY | APPROVAL_BLOCKED | part | Works locally on stored data; closed in production until the migrations are approved |
| CONTROL-MALWARE | PROVIDER_BLOCKED | part | Our side is built and tested with a stand-in at most |
| CONTROL-ACCOUNTING-PROVIDER | PROVIDER_BLOCKED | part | Our side is built and tested with a stand-in at most |
| CONTROL-PAYMENT | PROVIDER_BLOCKED | part | Our side is built and tested with a stand-in at most |
| CONTROL-OPS | PROVIDER_BLOCKED | part | Our side is built and tested with a stand-in at most |
| AI-17 | APPROVAL_BLOCKED | no | The owner has not defined it |
| AI-18 | APPROVAL_BLOCKED | no | The owner has not defined it |
| AI-19 | APPROVAL_BLOCKED | no | The owner has not defined it |
| AI-20 | APPROVAL_BLOCKED | no | The owner has not defined it |
