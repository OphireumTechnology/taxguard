# 18. Package for the outside security review

**This is a package, not a review.** Nobody outside the team has checked the system. The owner appoints someone who did not write this code.

## Structure and data

```mermaid
flowchart TB
  subgraph Browser
    U[Client, staff, administrator]
  end
  subgraph Server
    A[Sign-in and session] --> R[Role, assignment, practice, tax year] --> F[Route]
  end
  subgraph Database
    G[Function checks the person again] --> T[(Tables with row-level security)]
    G --> L[(Record that cannot be changed)]
  end
  U -->|"1 HTTPS"| A
  F -->|"2 server key, 284 functions"| G
  F -->|"3 private, checked for viruses"| V[(Files)]
```

## Threats

| Threat | Protection | Left over |
| --- | --- | --- |
| Client sees another client | Checked in the server and in each function; row-level security | Hosted settings not seen |
| Staff without assignment | Assignment for client and tax year | Shared tax drafts by design |
| Stolen session | Authenticator for staff, short life, sign-out everywhere | Clients may work without an authenticator |
| Administrator misuse | Second person, record of each view | One person can merge code (R18) |
| Changed or deleted record | Database refuses changes | The owner of the database can switch that off |
| Forged payment or signature message | Signature, time, only once | Only tested with stand-ins |
| Bad file | Type, size, virus check, quarantine | No real scanner |
| Commands hidden in a document | Data, never instructions; person decides | No real model tested |
| Exposed key | Scans, build check | **No proof that two keys were revoked (R1)** |
| Too many requests | Limit for each address and person | Counted in each process (R20) |
| Weak package | 0 known weaknesses in 381 packages | Dependabot off (R10) |

## Who may do what

| Role | Clients | Prepare | Approve | Money | Staff | Records |
| --- | --- | --- | --- | --- | --- | --- |
| Client | Own | Own answers | Own signature | Own invoices | - | - |
| Accountant, bookkeeper | Assigned | Yes | Never own work | Drafts | - | - |
| Reviewer | Assigned | - | Yes, not own work | - | - | - |
| Manager | Practice | - | Staffing, invoices | Approve | Assign | - |
| Administrator | Practice | - | - | Prices | Invite, block | Read |

## Material

| Topic | Where |
| --- | --- |
| Database functions: caller, rights, results | `database-function-inventory.csv` |
| Tables: row-level security and rights | `table-security-inventory.csv` |
| Forbidden requests | Report 8 |
| Secrets: names only | `.env.example` |
| Packages | `package-lock.json`; `npm audit` |
| Key incident | Report 5; values only from the owner |
| Risks | Report 21 |

## Scope of the penetration test

In: sign-in, session, separation of clients and practices, files, invoices, messages from providers, administrator, AI input. Out: production, real people, overload attacks, systems of the providers. Needs a staging system.

## Repeat our checks

`npm ci`, then `npm run verify -- --out <new folder>`. Synthetic data, local databases, no secret needed.

Commit: ____________ Findings: ____________ Name: ____________ Date: ____________
