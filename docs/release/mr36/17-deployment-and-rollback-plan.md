# 17. Deployment and rollback plan (MR36)

**For staging, after approval. No step here has been run against a hosted system.** Steps marked "owner" need explicit approval each time.

## Deploy

1. **Owner:** revoke the two leaked keys (report 13).
2. **Owner:** create the staging Supabase project and host, and enter the secrets there.
3. Choose the commit. All its checks on pull request 125 must be green.
4. Check the configuration. It prints codes, never values:
   `npx tsx scripts/staging/check-staging-config.ts --config-file <file>`
5. Build and check that exact commit:
   `npm ci`, `npm run lint`, `npm run build`, `npm run smoke:production-boundary`
6. Rehearse the migrations on a disposable database:
   `npm run staging:migration:release-candidate`
7. Write and rehearse a rollback script for every proposal in the batch that lacks one.
8. **Owner:** take a backup, then approve and apply one batch at a time in manifest order (`docs/development/staging-migration-manifest.json`). Compare the fingerprint after each batch.
9. **Owner:** record the approved proposals in `OWNER_APPROVED_PROPOSALS` through a reviewed change, then request the routes with `TAXGUARD_PRODUCTION_ROUTE_CUTOVER`. A route opens only if the database check passes.
10. **Owner:** deploy the exact commit.
11. Check `/api/health`, `/api/ready` and `/api/version`, then sign in with a synthetic account and MFA.

## Roll back

| Problem | Action |
| --- | --- |
| Bad release | Deploy the previous commit |
| Bad route | Remove it from `TAXGUARD_PRODUCTION_ROUTE_CUTOVER` and restart |
| Bad migration, no new data | Run its rollback script, newest first. **Only 9 of 116 proposals have one** (`docs/proposed-migrations/rollback/`); for the rest, restore the backup |
| Bad migration, new data written | Stop writes and restore the backup. **Owner decides**, because later data is lost |
| Provider fault | Unset its settings; the feature closes |
| AI fault | Use the kill switch |

MR36 itself has no migration, so undoing it needs only the previous commit.
