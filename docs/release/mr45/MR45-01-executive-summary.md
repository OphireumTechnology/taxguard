# 1. Executive summary (MR45)

| Area | Decision |
| --- | --- |
| Development | **GO** to continue and to review pull request 125 |
| Staging | **NO-GO** |
| Production | **NO-GO** |

Two exposed Google keys are still valid as far as we know. Only the owner can revoke them. There is also no staging system, no decision about the official database (D13), no CPA review and no outside security review.

Tested code: `2e39a01d`. Every check passed. Everything ran on one local computer with synthetic data. Nothing was merged, deployed or applied to a hosted database.

**This is an internal audit. The team that wrote the code checked it.**

| Question | Answer |
| --- | --- |
| Complete check | 37 of 37 checks passed, 0 failed, 0 unfinished. Tests: 6,181 passed, 0 failed, 1 skipped |
| Together with 126 and 127 | 11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,251 passed, 0 failed, 1 skipped |
| New defects found and repaired | 5 |
| Requirements of MR45 | 30: verified locally: 21, waits for the owner: 5, partly: 1, waits for others: 3 |
| Gaps from MR44 | 25 checked. **All 25 stay open**: each needs the owner, a professional, a provider or a hosted system. Two are smaller now (R21, R23) |
| Remaining gaps | 1 P0, 6 P1, 10 P2, 8 P3 |

## Found and repaired

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D111 | P2 | A screen that got no answer from the server showed "Loading" for ever | Every read of our API ends after 30 seconds with an error and "Retry". Changes are never cut off, because they may already be saved | `readTimeLimit.test.ts`, `24-client-switching.e2e.test.ts` |
| D112 | P2 | Free text for the assistant used a weaker filter than the AI agents | Both use the same filter | `aiSensitiveInput.test.ts` |
| D113 | P3 | The health pages of the development server said "live" and "operational" for things that nobody had tested | Says "not tested here"; the state of the database comes from its own check | `productionBoundary.test.ts` |
| D114 | P2 | Three demonstration forms showed an invented confirmation number and said that the request was stored | The forms say that nothing was sent or saved. No number | `demonstrationHonesty.test.ts`, `24-client-switching.e2e.test.ts` |
| D115 | P3 | A secret in a setting for the website would have been published without a warning | The build stops and names the setting, never the value | `publicSettingsGuard.test.ts` |

## New proof

- Each of the 137 database changes was interrupted before its end. The database was always exactly as before.
- The function that opens a session refused every wrong person and every wrong value we tried.
- After all changes were undone and made again, two practices were still separate.

## Not proven

- Why the audit log screen once hung (R23). It did not happen again.
- Anything on a hosted system, with a real provider or with real amounts of data.
