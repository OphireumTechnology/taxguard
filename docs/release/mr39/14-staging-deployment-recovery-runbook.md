# 14. Staging deployment and recovery runbook (MR39)

**Staging does not exist, and no step here has been run on a hosted system.** Steps marked "owner" need approval each time.

## Prepare

1. **Owner:** revoke the two exposed keys.
2. **Owner:** create a separate Supabase project and host for staging. Enter new secrets there; share none with production.
3. **Owner:** decide D13 and which migrations may be applied.
4. Choose one commit whose hosted checks are all green. Website and API must come from that commit.

## Check that commit

```
npm ci
npm run lint
npm run build
npm run smoke:production-boundary
npm run staging:migration:release-candidate
npx tsx scripts/staging/check-staging-config.ts --config-file <file>
```

The last command prints codes, never values.

## Deploy

1. **Owner:** take a backup.
2. **Owner:** apply one batch of approved migrations in the order of `docs/development/staging-migration-manifest.json`. Compare the fingerprint after each batch.
3. **Owner:** record the approved proposals in `OWNER_APPROVED_PROPOSALS` through a reviewed change, then name the routes in `TAXGUARD_PRODUCTION_ROUTE_CUTOVER`. A route opens only when its database check passes.
4. **Owner:** switch on `TAXGUARD_SECURITY_EVENTS`, so security events are stored.
5. **Owner:** deploy the commit.
6. Check `/api/health`, `/api/ready` and `/api/version`. Sign in with a synthetic account and MFA.

## Go back

| Problem | Action |
| --- | --- |
| Bad release | Deploy the previous commit |
| Bad route | Remove it from `TAXGUARD_PRODUCTION_ROUTE_CUTOVER` and restart |
| Bad migration, no new data | Run its rollback script, newest first |
| Bad migration, new data | Stop writes. The script refuses when it would delete rows. Restore the backup; later data is lost, so the **owner** decides |
| Lost or damaged database | Restore into a new project, compare, then switch |

## Restore a backup

1. Use `pg_dump` and `pg_restore` version 17, the version of the database.
2. Rehearse first: `npm run staging:backup:local`, with `TAXGUARD_PG_DUMP_BIN` and `TAXGUARD_PG_RESTORE_BIN` set to those programs. It uses a disposable database. With the complete PostgreSQL 17 `bin` folder it also rehearses a physical copy.
3. Restore into an empty database, never over a live one.
4. Compare the table counts and fingerprint, then check that one client cannot see another.

The local rehearsal passed: 198 tables and 9,328 rows backed up in 0.7 s and restored in 2.7 s. Rows, functions, rights and sign-in data matched, and the newest migration could be applied again. A physical copy of the running server took 9.4 s; its files were verified, it started on its own in 1.5 s, and it was identical.

## Accept staging when

1. Sign-in, MFA and recovery work for every role.
2. The browser suites pass against staging. The runner accepts only a local server today (R15).
3. One batch was rolled back and one hosted backup restored.
4. An alert reached a person.
