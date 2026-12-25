# 6. D13: draft decision on the database

**Status: PROPOSED. The owner decides.** Nothing was built that depends on the answer.

## Question

Which database holds the official records: the Supabase schema (A), the local PostgreSQL schema (B), or both (C)?

## Comparison

| Topic | A. Supabase | B. Local schema | C. Both |
| --- | --- | --- | --- |
| PostgreSQL | Standard PostgreSQL 17 | The same | The same |
| Who owns the structure | 137 tested changes in the repository | One file, no change history | Two sources |
| Going back | 124 rehearsed scripts; the first 13 need a backup | None | Two plans |
| Business rules in the database | 284 functions used by the server | 5 functions | Split |
| Separation of clients | Row-level security on every table; tested | In the server only | Half |
| Sign-in | Hosted, with authenticator | Would have to be built and run by us | Two |
| All or nothing for each step | In each function | In the server | Not across both |
| Record of changes | In the database, unchangeable | In the server | Two records |
| Connections | A pooler is part of the service | We run it | Two |
| Backup | Daily, by the provider; to any minute as an extra | We build and watch it | Two |
| Speed | Measured locally only | Measured locally only | Slower: two writes |
| Cost | Known monthly price (report 16) | Host plus our own time | Both |
| Recovery | Restore into a new project | By hand | Hard: two states |
| Dependence on one company | Medium. Data can leave with standard tools; sign-in and files need work | Low | Medium |
| Missing work | Functions for stages 12 to 18 | Almost everything above | All of A, and keeping both equal |

## Recommendation of engineering

**A.** The rules, records and separation exist there and are tested. B would need them again. C keeps two versions of the truth.

## What A would mean

1. The local schema stays for development and is retired later.
2. Filing, notices, renewal and rollover get functions, each with a rollback and tests.
3. The database is moved in batches, staging first.
4. To limit the dependence: only standard PostgreSQL in the changes, a monthly restore test outside the provider, sign-in and files behind our own adapters.

**Reversible?** Yes, until real data is stored. Then only with a backup.

## Decision

- [ ] A   - [ ] B   - [ ] C   Name: ____________ Date: ____________

The two smaller questions (table `taxguard_users`, job applications) are in `docs/release/mr38/03-d13-owner-decision-form.md`.
