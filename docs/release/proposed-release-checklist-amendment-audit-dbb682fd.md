# Proposed amendment to `docs/RELEASE_CHECKLIST.md` (owner review)

**Status: PROPOSED, NOT APPLIED.** `docs/RELEASE_CHECKLIST.md` is an inventoried governance document. Its SHA-256 is pinned in `docs/taxguard-master-traceability.json` `source_inventory`, and it carries the owner's sign-off. This file only proposes changes. Nothing below has been applied, and the checklist is byte-for-byte unchanged on this branch.

The amendment follows from the audit remediation of baseline `dbb682fd` (see `audit-dbb682fd-remediation.md`).

## How to apply it once approved

1. Edit the checklist exactly as shown below.
2. Refresh the checklist's `source_inventory` SHA-256 in `docs/taxguard-master-traceability.json`.
3. Run `npx vitest run traceabilityEvidenceIntegrity`.
4. Record the approval in §8 of the checklist.

## Proposed changes

### §4 Automated verification: add after the `npm run build` line

```diff
 - [ ] `npm run build` produces `dist/` and `build/server.cjs`.
+- [ ] `npm run smoke:production-boundary` passes against the release build (every check, including the routing
+  edge cases). It proves that path casing, encoding and conflicting `NODE_ENV` values cannot reach development
+  routers or start development mode from `build/server.cjs`.
+- [ ] Heavy suites (`npx vitest run`, `npm run test:db`, `npm run test:e2e`) were run under
+  `npm run validate:lock -- run --label=<who> -- <command>`, so that no other validation competed for the machine.
```

### §7 Operations: replace the first line

```diff
-- [ ] `GET /api/health` liveness and readiness respond; administrator diagnostics require authentication.
+- [ ] `GET /api/health` (liveness) answers `{"status":"available"}`; administrator diagnostics require authentication.
+- [ ] Before promotion, `npm run release:readiness -- <https origin> --expect-commit=<release sha>` reports `READY`:
+  `GET /api/ready` returns 200 `{"status":"ready"}` within the bounded deadline, and the deployed build commit matches.
+  Any other result (`NOT_READY`, `TIMEOUT`, `UNREACHABLE`, `INVALID_RESPONSE`, `COMMIT_MISMATCH`) blocks promotion.
+  An HTTP 200 from `/api/health` alone is never treated as readiness.
```

### §2 Database and migrations: add (consultation intake release)

```diff
+- [ ] Public consultation intake stays closed (`503 API_NOT_RELEASED`, with the telephone/e-mail fallback shown) until
+  the owner has approved proposals 20261012250000, 20261012270000, 20261014400000 and 20261014430000, they are
+  applied in manifest dependency order, the schema probe finds `taxguard_consult_submit`, and `public-consultations`
+  is added to `OWNER_APPROVED_PROPOSALS`.
```

## Why each change

| Change | Reason |
|---|---|
| Boundary smoke in §4 | Audit findings 1 and 2. The baseline build fails 30 of the 91 smoke checks: casing reached development routers and bypassed origin validation, and conflicting `NODE_ENV` values started development mode. |
| Validation lock in §4 | Concurrent agents running full suites on one machine caused timing failures that looked like regressions (Master Recovery 31.0, phase 01). |
| Readiness gate in §7 | Audit finding 3. Liveness is not readiness. The hosted health check stays `/api/health`, and promotion requires `/api/ready`. |
| Consultation gate in §2 | Audit finding 4. The UI already falls back safely, and the API stays closed until the owner approves the cutover. |
