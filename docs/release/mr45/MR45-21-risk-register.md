# 21. Risks

| # | Risk | Chance | Effect | What reduces it | Who |
| --- | --- | --- | --- | --- | --- |
| 1 | Exposed Google keys are used | High | High | Revoke today | Owner |
| 2 | A wrong tax figure reaches a client | Medium | High | Results provisional; stage 9 closed; CPA | Owner, CPA |
| 3 | Hosted system behaves differently | High | High | Staging before production | Owner |
| 4 | A weakness nobody inside saw | Medium | High | Outside review and test | Owner |
| 5 | Two databases drift apart | Medium | High | Decide D13 | Owner |
| 6 | One person merges a mistake | Medium | High | Require a review (R18) | Owner |
| 7 | Data kept too long or without consent | Medium | High | Policy (R11) | Owner, lawyer |
| 8 | Claims on the website without proof | Medium | Medium | Prove or remove (R25) | Owner, lawyer |
| 9 | Pull request 125 is very large | High | Medium | Review by area; package in report 18 | Reviewer |
| 10 | Audit log screen hangs again | Low | Low | Ends with "Retry"; trace | Engineering |
| 11 | Drive C fills up and the computer stops | High | Medium | Free 10 GB | Owner |
| 12 | A provider changes its rules | Medium | Medium | Own adapters, tests against its sandbox | Engineering |
| 13 | A database change is applied without a transaction | Low | High | Rule in report 7 | Operator |
