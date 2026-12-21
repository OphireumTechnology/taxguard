# 3. Remaining gap register (MR35)

Each gap is either blocked on an authorization or decision the engineering work cannot supply ("Owner"), or engineering work still to do ("Engineering").

| # | Gap | Blocks | Who | What closes it |
| --- | --- | --- | --- | --- |
| 1 | Authoritative schema not decided (D13). The two schemas share 30 table names and every one differs; 23 tables are local-only | Port of local-only features; migration plan | Owner | Decision on report 5, then engineering ports the local-only features as additive Supabase proposals |
| 2 | No staging environment (project, host, secrets) | Every hosted gate | Owner | Create it; the validator reports `READY_FOR_OWNER_REVIEW` |
| 3 | No read access to the hosted database | Fingerprint comparison, hosted RLS and bucket checks | Owner | Read-only credentials for a fingerprint run |
| 4 | No hosted migration applied, including the shared rate limit proposal | Shared rate limits across instances | Owner | Approval per batch, staging first |
| 5 | No external provider commissioned: signature, e-file, email, SMS, OCR, malware scanning, payments | Stages 11–13, notifications | Owner | Contracts, sandbox certification, EFIN/ETIN, MeF ATS (report 9) |
| 6 | 2025 tax figures not confirmed; no other year supported; no state tables | Tax calculation for real clients | CPA | Signed review |
| 7 | No outside security review or penetration test | Release | Owner | Commission one on staging |
| 8 | Retention, legal hold, custody and consent policy | Stage 16 | Owner, counsel | Policy |
| 9 | Old database files in Git history (D23) | Clean public history | Owner | Approve a history rewrite |
| 10 | 55 open pull requests need decisions (report 11) | Repository hygiene | Owner | Decisions in report 11 |
| 11 | Alerts have no person or channel to go to | Operations | Owner | Paging choice and on-call ownership |
| 12 | Hosted AI providers: no data-processing terms | Any hosted model on client data | Owner | Approval and terms; off by default |
| 13 | The E2E runner refuses non-loopback origins, so it cannot run against staging | Staging browser acceptance | Engineering | A staging runner with synthetic users, once staging exists |
| 14 | 66 setting names that server code reads are missing from `.env.example` (inventory in report 12) | Clear operator documentation | Engineering | Document them, with development-only settings marked |
| 15 | Local E2E is sensitive to memory and socket pressure on the development machine (E1) | Local repeatability only; hosted CI is green | Engineering, owner (machine) | Run long suites on an idle machine or a CI runner; optionally serve the built client in E2E to cut module requests |
| 16 | About 20 canonical routes are not opened directly by the default E2E profile; the MR35 portal audit profile covers them separately | Portal coverage | Engineering | Results in report 8 |
| 17 | PR #125 needs review by someone other than its author | Merge | Owner | Review |
| 18 | Auto-fix monitoring for PR #125 was not enabled: the request was refused by the session's permission check | CI repair while away | Owner | Allow it in the app, or leave it off |
