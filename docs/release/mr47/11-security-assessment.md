# 11. Security

This is our own check. It does not replace a test by an outside person.

| Area | Result |
| --- | --- |
| Exposed keys | **Open, critical** (report 12) |
| Secrets in files, commits since `main`, built website | None found |
| Requests to database functions without permission | 18,264, 0 answered wrongly |
| Tables without protection by row | None. MR47 adds no table. List: `../mr46/table-security-inventory.csv` |
| Data of another practice or client | Refused in every test |
| Two-step sign-in, sessions, recovery by two people | Passed with a stand-in; not hosted |
| Requests that try to pass the server's limits | "security" check passed |
| Known weak packages | None of high or critical level |
| Approvals: own work, wrong role, old version | Refused |
| Electronic filing | Closed. No way around it found |

## The new database functions

They run only for the server, check person and client first, and refuse a request without a key. The old versions of the note functions are removed, so no unprotected way stays open.

## Not checked

A hosted system, real providers, and behaviour under an attack from outside.
