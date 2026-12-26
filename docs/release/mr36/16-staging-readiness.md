# 16. Staging readiness (MR36)

**Staging does not exist. Nothing was created.** This is the plan to build it; report 17 has the commands.

| Part | Requirement | Ready in the repository | Owner |
| --- | --- | --- | --- |
| Hosting | Own service and domain, separate from production | Build and boundary check | Create |
| Database | Own Supabase project | 130 manifest entries in order; only 9 of 116 proposals have a rollback script | Create, approve batches |
| Secrets | Own values, none shared with production | Registry and validator | Enter in the host's secret store |
| Identity and MFA | Supabase sign-in with a second factor | Tested against an emulator | Enable, test recovery |
| Users | Synthetic only | `stagingSeed.db.test.ts` | Approve |
| Documents | Private bucket, malware scanner | Adapters | Choose a scanner |
| Providers | Sandboxes only | Interfaces, off by default | Contracts |
| Health and alerts | `/api/health`, `/api/ready`, alert log | Yes | On-call person and channel |
| Backup | Restore drill | Local rehearsal | Hosted drill |
| Access | Named people, least privilege | Role model | Decide |

## Accept staging when

1. The configuration validator reports `READY_FOR_OWNER_REVIEW`.
2. The database fingerprint matches the repository.
3. The 13 unvalidated constraints return 0 violating rows.
4. Sign-in, MFA and recovery work for every role.
5. The browser suites pass against staging. This needs a staging runner; today's runner accepts only a local server.
6. One migration batch has been rolled back and one backup restored.
7. An alert has reached a person.
