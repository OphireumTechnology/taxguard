# 13. Production release checklist (MR35)

**Every gate must be met and signed before production.** "Engineering" means something this repository can show. "Owner", "CPA" and "Counsel" mean decisions that only those people can make. Status as of MR35:

| # | Gate | Who | Evidence required | Status |
| --- | --- | --- | --- | --- |
| 1 | All hosted CI checks pass on the exact release SHA | Engineering | Actions run links | Met for `018a3250`; re-check on the final SHA |
| 2 | Unit, database and browser suites pass locally on the release SHA | Engineering | Commands and logs (`10-github-ci-verification.md`) | See report 10 |
| 3 | Three consecutive complete browser runs without unexpected failures | Engineering | `scratchpad/logs/mr35-e2e-run{1,2,3}.log` | See report 10 |
| 4 | Authoritative schema decided (D13) | Owner | Signed decision on `05-database-reconciliation.md` | Open |
| 5 | Staging project, host and secrets exist and pass the validator | Owner, engineering | Validator output `READY_FOR_OWNER_REVIEW` | Open: no staging |
| 6 | Hosted database fingerprint matches the production version map | Owner (read access), engineering | Fingerprint report | Open: no read access |
| 7 | Every migration batch approved, applied to staging and rolled back once | Owner, database | Approval record and rehearsal log | Open |
| 8 | Backup and point-in-time restore drill on staging | Owner, database | Drill record | Open |
| 9 | Hosted identity with MFA (AAL2) for every staff role, recovery tested | Owner, engineering | Staging test record | Open |
| 10 | Providers commissioned in their sandboxes and then contracted: signature, e-file (EFIN/ETIN, MeF ATS), email, SMS, OCR, malware scan, payments | Owner | Contracts and sandbox certification records | Open: none commissioned |
| 11 | 2025 tax tables confirmed; rules for any other year supported | CPA | Signed review | Open |
| 12 | Outside security review and penetration test on staging | Owner | Report | Open |
| 13 | Retention, legal hold, custody and consent policy (Stage 16) | Owner, counsel | Policy | Open |
| 14 | Old database files removed from Git history (D23) | Owner approval | History rewrite record | Open |
| 15 | Open pull requests decided (`11-pull-request-reconciliation.md`) | Owner | Decisions | Open |
| 16 | AI providers: data-processing terms and owner approval before client data reaches a hosted model | Owner | Approval | Open: off by default |
| 17 | Monitoring delivery to a person (pager or email) and on-call ownership | Owner | Runbook | Open |
| 18 | Merge of #125 after review by someone other than its author | Owner | Approved review | Open: draft |
| 19 | Production deployment of the exact SHA | Owner | Approval | Not authorized |

**Determination: NO-GO.** Gates 4 to 19 are open, and engineering cannot close any of them alone.
