# 6. How much is done

| Question | Rows of 230 | Share |
| --- | --- | --- |
| Built | 197 | 85.7% |
| Built in part | 22 | 9.6% |
| Not built | 11 | 4.8% |
| Verified on this computer | 168 | 73.0% |
| Approved for release | 0 | 0% |

**Read the jump with care.** Most of it is a new judgement, not new software. With the words of the old list the numbers would still be 130 built and 60 validated. The old list calls 60 agents "inert" or "bounded", although each has code, a contract and a run on a real database today. It calls 70 finished parts "insufficiently tested", mostly because an approved migration, a hosted system or a real service was missing; these are still missing, and "verified on this computer" does not say otherwise. No requirement was added, removed or merged. Each row keeps its old status beside the new one.

## The rule

1. **Verified** only if every automated test that the row names exists and its part of the complete check passed without a failure.
2. An agent whose tax law is not confirmed waits for a CPA, also when all its tests pass.
3. An agent whose results nobody may decide waits for the owner.
4. A stage counts as waiting as long as anything from outside is missing, also when its software is complete.
5. Nothing is approved for release. `VERIFIED_LOCAL` is no permission.

## From the old to the new status

| Old status | New status | Rows |
| --- | --- | --- |
| Implemented and validated | VERIFIED_LOCAL | 60 |
| Implemented but insufficiently tested | IMPLEMENTED_UNVERIFIED | 1 |
| Implemented but insufficiently tested | VERIFIED_LOCAL | 69 |
| Missing or incomplete | APPROVAL_BLOCKED | 20 |
| Missing or incomplete | CPA_BLOCKED | 1 |
| Missing or incomplete | PROVIDER_BLOCKED | 2 |
| Missing or incomplete | VERIFIED_LOCAL | 1 |
| Requires external infrastructure | APPROVAL_BLOCKED | 1 |
| Requires external infrastructure | PROVIDER_BLOCKED | 7 |
| Requires human policy or regulatory approval | APPROVAL_BLOCKED | 14 |
| Requires human policy or regulatory approval | CPA_BLOCKED | 16 |
| Requires human policy or regulatory approval | VERIFIED_LOCAL | 38 |

## By area

| Area | VERIFIED_LOCAL | IMPLEMENTED_UNVERIFIED | APPROVAL_BLOCKED | PROVIDER_BLOCKED | CPA_BLOCKED |
| --- | --- | --- | --- | --- | --- |
| AI workforce | 41 | 0 | 6 | 0 | 16 |
| Accounting | 9 | 0 | 0 | 0 | 0 |
| Controls | 78 | 0 | 0 | 0 | 0 |
| Database | 0 | 0 | 1 | 0 | 0 |
| Documents | 4 | 0 | 0 | 0 | 0 |
| Governance | 0 | 0 | 6 | 0 | 0 |
| Integrations | 0 | 0 | 0 | 4 | 0 |
| Pages | 11 | 0 | 0 | 0 | 0 |
| Portals | 8 | 0 | 0 | 0 | 0 |
| Roles | 0 | 0 | 10 | 0 | 0 |
| Security | 13 | 1 | 0 | 0 | 0 |
| Tax | 4 | 0 | 0 | 0 | 0 |
| Workflow | 0 | 0 | 12 | 5 | 1 |

All rows: `05-MASTER-REQUIREMENTS.csv`. The column of security is a general sentence; report 27 has the proof.
