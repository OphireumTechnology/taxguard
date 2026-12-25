# 1. Executive summary (MR44)

| Area | Decision |
| --- | --- |
| Development | **GO** to continue and to review pull request 125 |
| Staging | **NO-GO** |
| Production | **NO-GO** |

Two exposed Google keys are still valid as far as we know. Only the owner can revoke them. There is also no staging system, no decision about the official database (D13) and no approved tax rule.

Tested code: `b003d1f1`. Every check passed. Everything ran on one local computer with synthetic data. Nothing was merged, deployed or applied to a hosted database.

**This is an internal audit. The team that wrote the code checked it.**

| Question | Answer |
| --- | --- |
| Complete check | 37 of 37 checks passed, 0 failed, 0 unfinished. Tests: 6,117 passed, 0 failed, 1 skipped |
| Together with 126 and 127 | 11 of 11 checks passed, 0 failed, 0 unfinished. Tests: 6,121 passed, 0 failed, 1 skipped |
| New defects found and repaired | 12 |
| Requirements | 22: verified locally: 15, blocked: outside person or provider: 3, blocked: owner: 4 |
| Open gaps | 25: 1 P0, 6 P1, 10 P2, 8 P3 |

## What MR44 found

Four of the eight MR43 repairs were not complete. The new audit repaired the rest. The new tests were also run on the old screens, where they fail as they should.

| Id | Priority | Finding | Repair | Tests |
| --- | --- | --- | --- | --- |
| D99 | P2 | In the ledger, book-to-tax and ledger review, the figures of the previous client or tax year came back when an action answered after the change | An answer counts only while its client and year are open | `03-ledger-b2t-cases.e2e.test.ts` |
| D100 | P2 | Document review showed the values read from the previous document, perhaps of another client, under the open one | The answer counts only for the open document | `24-client-switching.e2e.test.ts` |
| D101 | P2 | Details of one appointment, or messages of one conversation, appeared under another one | Late answers are dropped | `24-client-switching.e2e.test.ts` |
| D102 | P2 | A note, task or reason typed for one client was still there after another client was opened | Drafts are cleared when another client is opened | `24-client-switching.e2e.test.ts` |
| D103 | P2 | Seven more places showed "none" when loading had failed, among them tax templates, mapping rules, categories, accounts and notices | The failure is said, with a retry | `07-tax-engine.e2e.test.ts`, `24-client-switching.e2e.test.ts` |
| D104 | P2 | The development calculation for companies counted unposted entries and entries of other years. In the test, 1,000 dollars became 121,000 | Only posted entries of the tax year count | `devTaxCalculation.db.test.ts` |
| D105 | P2 | A figure confirmed while a calculation was running could be missing from a result that looked current | Reading and saving happen under one lock | `devTaxCalculation.db.test.ts` |
| D106 | P2 | Returns with a high income, or with a very small profit, were marked as calculated although two taxes are not worked out and one limit is open | These results are marked provisional, with the reason | `mr44TaxCalculation.test.ts` |
| D107 | P3 | When a test database did not start, the reason was thrown away | The reason is shown; only a taken port leads to another port | `devTaxCalculation.db.test.ts` |
| D108 | P2 | The verify command had three weak points: evidence of the browser suites was missing; the reports were not repeated together with their evidence; on Windows it did not notice a check that was still running after the command itself had been ended | All three repaired and tested with real interruptions | `verificationManifest.test.ts` |
| D109 | P3 | After saving, or after "Load more", eight lists could show the entries of the filter chosen before. In the audit log, entries of two filters were mixed | The list always belongs to the filter on the screen | `24-client-switching.e2e.test.ts` |
| D110 | P3 | The authorization report had no rule for the function that opens a session, and reported it as a failure | A narrow rule: other active people of the practice get a session of their own, everybody else must be refused | `authorizationReport.test.ts` |

## Not proven

- Nothing was tested on a hosted system or with a real provider.
- No tax professional confirmed the rules, and no outside security test was made.
- The source was searched by pattern and by reading the reachable screens; not every line was read by a person.
