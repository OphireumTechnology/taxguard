# 02 — Repository Baseline

| Field | Value |
|---|---|
| Repository | `https://github.com/OphireumTechnology/taxguard` |
| Authenticated GitHub Account | `OphireumTechnology` (`GH_TOKEN`, scopes: `gist`, `read:org`, `repo`, `workflow`) |
| Workspace Path | `C:\Users\USER\.gemini\antigravity\scratch\taxguard` |
| Original Preserved Branch | `antigravity/audit-repair-mr46` at `8cf069504f836d1e3927416cfee64f1cf3757b5b` (untouched) |
| Original PR #125 Baseline | `b633a7a22a21106767cbff830c4e2db843084296` |
| Current PR #125 Head (Fetched) | `c06bd13e735e5d09b953c752498cccd51cfa52ca` (`docs(release): MR47 closure with 24 reports for the verified code`) |
| Antigravity 3.0 Integration Branch | `antigravity/independent-audit-integration-03` (branched from `c06bd13e`) |
| `claude/mr48-integration` on GitHub | **UNAVAILABLE** (not found on `origin` after `git fetch --all --prune`) |
| MR49 Branch on GitHub | **UNAVAILABLE** (not found on `origin` after `git fetch --all --prune`) |
| Open Secret-Scanning Alerts | **2 open `google_api_key` alerts** (values not retrieved or exposed; tracked as R1) |
| Dependabot Alerts | Unavailable / disabled (tracked as R10) |

## Preserved Prior Baseline Results (`8cf06950` on `b633a7a2`)

These results apply to checkpoint `8cf06950` only and are **not** claimed as current-head results until re-verified on the final `antigravity/independent-audit-integration-03` commit:

- TypeScript (`tsc --noEmit`): PASS
- Production build (`vite build` + `esbuild`): PASS
- Targeted existing tests: 261 passed
- Initial Antigravity regression tests (`auditRepairMr46.test.ts`): 10 passed
- Full unit & HTTP tests: 5,168 passed, 0 failed, 1 skipped
- PostgreSQL tests (`npm run test:db`): 586 passed, 0 failed
- Production dependency smoke: PASS (0 vulnerabilities)
- Secret scan: 2,434 files, 0 findings
- Branding verification: 48/48
- Traceability inventory: 230 requirements, 61 agents, 18 stages
- Migration release candidate: 139 entries, 43 replay-safe proposals
- Local recovery verification: 198 tables, 7,219 rows
