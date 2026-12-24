# 18. Final decision (MR40)

| Question | Decision |
| --- | --- |
| Is the code ready for the owner's review? | **Not yet.** One browser test failed in the last complete run and is unexplained |
| Staging | **NO-GO** |
| Production | **NO-GO** |

## What staging needs

1. The two exposed keys are revoked and their use is reviewed.
2. The owner approves a staging project, its cost and the first migrations.
3. The failed browser test is explained (report 13).

## What production needs as well

1. D13 is decided.
2. Staging is accepted, with one rollback and one restore done there.
3. A CPA confirms the tax rules.
4. An independent person reviews the code, and an outside company tests the security.
5. Each provider works in its own test environment.
6. Somebody receives alerts.
7. Retention and consent rules are written.
8. The owner releases it.

Green checks do not prove that production is ready. Engineering does not approve its own release.

Owner: ____________ Decision: ____________ Date: ____________
