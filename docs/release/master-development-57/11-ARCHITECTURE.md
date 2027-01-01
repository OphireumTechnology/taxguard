# Architecture, server and database

```
Browser (React)  ->  Server (Express)  ->  Functions of the database (PostgreSQL)  ->  Tables
                        |                        checks person, practice, case again
                        +-> AI gateway -> agents A00 to A60 -> result waits for a person
                        +-> Outside services: none is connected
```

| Part | What it does | Rule |
| --- | --- | --- |
| Pages | Show what the server answers | A page never decides about access |
| Server | 511 addresses | Checks sign-in, role, practice and case |
| Database | 323 functions, 157 migrations | Tables are closed; only checked functions reach them |
| Agents | 60 work, A39 is reserved | They advise. A second person decides |
| Tax rules | A rule counts only after a second person approved it | No figure is confirmed by a CPA yet |

## Addresses of the server

| State in production | Number |
| --- | --- |
| AFTER_RELEASE | 258 |
| VOLATILE_REFUSED | 145 |
| DURABLE | 44 |
| DURABLE_GATED | 29 |
| DIAGNOSTIC | 14 |
| RETIRED | 13 |
| STATELESS | 7 |
| PROVIDER_REFUSED | 1 |

`DURABLE` and `STATELESS` answer today. `AFTER_RELEASE` and `DURABLE_GATED` open only when their migration is approved. `VOLATILE_REFUSED` and `RETIRED` stay closed. Full list: `06-API-ADDRESSES.csv`.

## New: plans of a case

- Migration proposal `20261231090000_taxguard_case_plans.sql`. **Applied nowhere.** It has a way back.
- The server calculates each scenario. A person cannot type a result.
- A submitted plan never changes. A change is a new plan.
- The preparer cannot approve the own plan. It needs an approved calculation.
- If the calculation, its evidence or its rules change, the plan says so and cannot be approved.

## Agents A12 to A19

| Agent | Rule since 57.0 |
| --- | --- |
| A12 Bookkeeping | Amount and text must fit together. Transfers, loans and refunds go to a person |
| A13 Reconciliation | Opening balance plus movements must give the closing balance, for bank and ledger apart |
| A14 Journal | Every line names a document with version and checksum. Otherwise no approval |
| A15 Statements | Balance sheet, income, cash and equity are compared, each on its own |
| A16 Book to tax | Every amount names a document; both depreciation amounts are needed. Otherwise no approval |
| A17 Research | Every source names its documents and its days in force. No approval of a position |
| A18 Federal | Every fact can name its documents; what is missing is listed. For comparison only, no approval |
| A19 State | The same for every state. Filing duties stay open, no approval |

For A14 and A16 the rule is calculated again from the stored result when a person decides.
