# Applying the database migrations

For the one person who applies migrations. **Nothing here is approved.** Do not start without a written approval of the owner for this database. No proposal has been applied to a hosted database yet. Always do staging first.

## Why there are special files

`node scripts/staging/migration-apply-packet.mjs` writes one file for each of the 164 migrations into `qa/migration-apply/`. It connects to nothing. The SQL is the reviewed SQL; around it, each file keeps these rules by itself:

| Rule | What the file does |
| --- | --- |
| One person at a time | A second person gets `ANOTHER_MIGRATION_IS_RUNNING` at once |
| A limit for waiting | It gives up after 5 seconds if a table is in use, so nobody else has to wait behind it |
| A limit for working | It stops after 5 minutes |
| Everything or nothing | One transaction. After any error, or a lost connection, nothing has changed |
| The tested order | A file out of its turn is refused |
| Only with an approval | It asks for the number of the approval (`CHANGE_RECORD_REQUIRED`) |
| A correct history | It records the number at the start of the file name. The server looks for that number before it opens a route |

Do not use `supabase db push`, and do not take numbers from `production-migration-version-map.json`: with those numbers proposal-gated production routes would stay closed.

## Before you start

1. The owner has approved: which database, up to which file, when. Write down the number of the approval.
2. There is a backup from today, and a restore of it has been tried on another database.
3. The application is stopped or in maintenance. 30 of the first 137 files need tables that nobody uses at that moment.
4. The code is the approved commit, `git status` shows no change, and `node scripts/staging/migration-manifest.mjs` answers "verified".
5. You have a **direct** connection (port 5432). The pooled connection on port 6543 can change the session between commands and is not suitable.
6. Nobody else applies migrations. Tell the others.

## Steps

1. Write the files:

   ```
   node scripts/staging/migration-apply-packet.mjs
   ```

2. Look at the history of the database, read only:

   ```
   psql -c "SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version"
   ```

   - The table does not exist (new project): run `000_prepare_history.sql` once.
   - It shows numbers that are not in our list: **stop.** The files refuse with `UNKNOWN_MIGRATION_RECORDED`. Find out first what was done to this database.

3. Apply the files one by one, in the order of their numbers. Put the number of the approval in the place of `CR-0000`:

   ```
   psql -v ON_ERROR_STOP=1 -c "SET taxguard.change_record = 'CR-0000'" -f 001_20260928000000_taxguard_core_schema.sql
   ```

   Give the address and the password through the service file or `PGPASSWORD` of your own session. Never write them into a command, a file of this repository or a message.

4. After each file the last answer must be `COMMIT`. With any other answer: stop and use the table below.
5. After the last file:
   - the history shows all approved numbers;
   - `node scripts/verify-post-restore.mjs` says `DATABASE_READY`;
   - the administrator status shows `VERIFIED` for each route that the owner has opened.
6. Write down: approval, database, commit, first and last file, start, end, name, and every error.

## When a file stops

In every case the database is as it was before this file.

| Answer | Meaning | What to do |
| --- | --- | --- |
| `55P03` lock timeout | A table is in use | Find who uses it, or wait. Then the same file again |
| `ANOTHER_MIGRATION_IS_RUNNING` | Someone else is applying | Stop. Speak with that person |
| `ALREADY_APPLIED` | This file is done | Go to the next one |
| `EARLIER_MIGRATION_MISSING` | A file was skipped | Apply the number shown first |
| `LATER_MIGRATION_ALREADY_APPLIED`, `UNKNOWN_MIGRATION_RECORDED` | The database is not what we tested | **Stop.** Do not change the history by hand. Tell the owner |
| `CHANGE_RECORD_REQUIRED` | No approval given | Set the number of the approval in the same session |
| Connection lost | It is not known whether the last file was completed | Read the history. If the number is there, it was; if not, the same file again |
| Any other error | The file does not fit this database | **Stop.** Keep the text of the error and tell the developers |

Never run half of a file, and never remove one of its limits.

## The way back

`back/` holds the way back for 151 files. It is for a fault that cannot be repaired forwards.

- It needs its own approval and a fresh backup. A way back can remove data that was entered since.
- Newest first, one by one: `back/164_….back.sql`, then `back/163_….back.sql`. Any other order is refused with `NEWER_MIGRATION_STILL_APPLIED`.
- `docs/release/mr47/migration-rollback-verification.csv` says for each file whether its way back was tested with data or for the structure only.
- The first 13 files have no way back. For these, restore the backup.
- Put the matching version of the application back as well.

## What was tested

`src/tests-db/migrationApplyPacket.db.test.ts` uses exactly these files on local, disposable PostgreSQL databases: all 164 forwards, 151 back and forwards again, two people at once, a table in use, a lost connection, a wrong order, and the check of all catalogued routes by the server.

Not tested: a hosted database, the `psql` program itself (it is not on the development computer), and the time with real amounts of data. Staging is there to find that out.
