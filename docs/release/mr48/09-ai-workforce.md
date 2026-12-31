# 9. AI agents

**No AI model is connected. 61 agents are defined, 0 are in use. A39 is reserved and has no task.**

| Source | Decision |
| --- | --- |
| Stricter checks of the review branch | Taken over; their 1,409 tests passed here |
| Its new part for duplicate reviews (A10) | **Not taken:** 34 of its own tests fail |
| Its second version of A12 to A26 | Not taken: the newer one is already here |

| Rule | State |
| --- | --- |
| Approve, file, pay or sign | No agent can |
| Result of an agent | "Advice, a person must check". It never becomes a tax fact by itself |
| Role, client, year | Checked by the server for each run |

Two gaps were found after the complete check: the agents that read documents cannot reach a real document yet (R32), and results and decisions get no entry in the audit log (R33).

Missing: an account and data terms for a model, test cases checked by a professional, and the release of each agent by the owner.
