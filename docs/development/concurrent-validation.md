# Running TaxGuard validation alongside other development agents

Several agents (Claude Code, Codex and people) may develop TaxGuard on one machine at the same time. The heavy suites are CPU- and disk-bound:
- the full unit suite (`npx vitest run`);
- browser E2E (`npm run test:e2e`);
- disposable PostgreSQL (`npm run test:db`).

When two of them run at once, timing-sensitive tests fail, and the failures look like regressions. On 2026-12-06 a source-scan test went from under 1 s to more than 8 s while another agent ran E2E, DB and unit suites in parallel.

## Isolation already provided by the harnesses

| Resource | How it is isolated |
|---|---|
| PostgreSQL | Each run starts its own embedded server on a random free loopback port, with a random password and a unique data directory (`<TAXGUARD_DB_TEST_DIR or tmp>/taxguard-db-tests/pg-<pid>-<random>`). It removes only that directory (`src/tests-db/harness.ts`). |
| E2E server | Random free loopback port, its own temp directory and synthetic credentials per profile (`scripts/e2e/run-e2e.mjs`). |
| Working trees | One `git worktree` per agent and branch. Never let two agents edit the same tree. |

The shared resource that needs coordination is the machine itself, which is what the lock below is for.

## The validation lock

Run every heavy suite through the lock:

```
npm run validate:lock -- run --label=<agent-or-person> -- npx vitest run
npm run validate:lock -- run --label=<agent-or-person> -- npm run test:e2e
npm run validate:lock -- run --label=<agent-or-person> -- npm run test:db
npm run validate:lock -- status
npm run validate:lock -- recover
```

**Where the lock lives.** The lock file is `taxguard-validation.lock` in `TAXGUARD_VALIDATION_LOCK_DIR`, or the OS temp directory by default. Every agent must resolve the same directory. On this workstation every agent's temp directory is `D:\TaxGuard\Temp`. Agents running under another Windows account should set `TAXGUARD_VALIDATION_LOCK_DIR=D:\TaxGuard\Temp`.

**What the lock records.** It records the owner (label, pid, host, user, worktree, branch, commit), the command, `acquiredAt`, and `heartbeatAt`, which is refreshed every 15 s.

**Waiting.** `run` waits for the lock for up to 4 hours by default (`--wait-ms=` to change). If it gives up, it exits with 75. Before starting, it also waits while heavy TaxGuard processes from agents that do not use the lock are running: any `vitest run` or `run-e2e.mjs` outside its own process tree. Pass `--no-foreign-check` to skip that check.

**Release.** The lock is released when the command exits, and its exit code is passed through. A holder only ever releases or refreshes its own lock; a random token is checked.

**Recovery.** A lock is stale only when its owner process is gone on the same host, or its heartbeat is older than 10 minutes (`--stale-ms=`). Unreadable or foreign-host locks are never treated as stale on pid grounds. `recover` (or the next `run`) renames a stale lock to `taxguard-validation.lock.stale-<time>-<pid>` as evidence and never deletes it. A live owner's lock is never removed. If a lock looks stuck, check `status` first: the owner's pid, branch and heartbeat show who to ask.

Lightweight checks (`npm run typecheck`, a single test file, `npm run smoke:production-boundary`, `npm run release:readiness`) do not need the lock.
