# 3. D13: owner decision form (MR38)

**Nothing here is approved or applied.** The background is in `docs/release/mr37/01-d13-decision-plan.md`. Only the owner fills in the decision lines.

## Question 1. Is Supabase the authoritative database, with the ownership and identity rules of the plan?

| Topic | Answer |
| --- | --- |
| Current implementation | Production code uses only Supabase: 196 tables, all with row level security. A separate local application has 53 tables and no row level security. Production refuses to start it |
| Alternatives | A. Supabase (recommended). B. The local schema. C. Both |
| Why A | Rules, audit and isolation are enforced in the database and tested there. B would need all of that written again. C means two versions of the same facts |
| Security impact | A keeps row level security and server-only functions. B removes both until rebuilt |
| Data migration | None from the local databases, which hold synthetic data. The hosted project must first be compared, read-only |
| Backward compatibility | The 30 shared table names differ in structure, so neither schema can be copied over the other. Local-only features stay local until ported |
| Rollback requirements | Each port only adds, with a rehearsed rollback. Once real data is written, a backup and the owner are needed |
| Complexity | High: functions for filing, acknowledgment, notices, renewal and rollover are missing |

**Decision:** ☐ A ☐ B ☐ C Name: ____________ Date: ____________

## Question 2. Keep or merge `taxguard_users`?

| Topic | Answer |
| --- | --- |
| Current implementation | Production identity lives in `taxguard_identities` and `taxguard_members`. `taxguard_users` holds a second copy of email, name, role and status. In the production code only account reconciliation writes it. Two registration tables refer to it. It has columns for a password hash and an authenticator secret, which production never fills |
| Alternatives | A. Keep it as a registration record that decides nothing, and later remove the password, secret, role and status columns (recommended). B. Merge it into `taxguard_identities`. C. Leave it as it is |
| Why A | It ends the second source of truth without moving identities. B is cleaner in the end but touches sign-in |
| Security impact | A removes unused columns for secrets. C leaves a role and status that can disagree with the real ones |
| Data migration | A: confirm that the columns are empty on the hosted project first. B: match every row by Supabase user id and repoint two references |
| Backward compatibility | A: account reconciliation must stop writing role and status. B: also registration |
| Rollback requirements | A: the columns can be restored empty. B: needs a backup |
| Complexity | A low. B medium to high |

**Decision:** ☐ A ☐ B ☐ C Name: ____________ Date: ____________

## Question 3. Do job applications belong in this product?

| Topic | Answer |
| --- | --- |
| Current implementation | The public careers form works on the development server, which keeps applications in memory. The local application has a table, `taxguard_career_applications`. Production has no table and no route, so the form shows an error there |
| Alternatives | A. Leave them out and link to email or a hiring service (recommended). B. Add a table with its own access rule and deletion date |
| Why A | Applicant data is personal data unrelated to tax work, and no retention rule exists |
| Security impact | A keeps the data out of a taxpayer system. B adds personal data that needs access, export and deletion rules |
| Data migration | None: only synthetic data exists |
| Backward compatibility | A: the form is replaced by a link, and the recruiter screen goes. B: nothing changes for visitors |
| Rollback requirements | A: none. B: a rollback that refuses while applications exist |
| Complexity | A low. B medium, plus a retention policy |

**Decision:** ☐ A ☐ B Keep applications for: ____________ Name: ____________ Date: ____________

## After the decision

1. Engineering records it and writes one proposal per change, each with a rollback and tests.
2. Staging first. Production needs its own approval.
