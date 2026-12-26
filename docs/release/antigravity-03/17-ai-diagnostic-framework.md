# 17 — AI Diagnostic Framework Coordination (DAG01–DAG10)

Claude has been assigned MR49 AI Diagnostic implementation (not present on GitHub during this run). To avoid duplication, this document defines independent verification specifications and acceptance contracts for `DAG01`–`DAG10`:

| ID | Diagnostic Domain | Required Evidence | Key Verification Criteria (Anti-Fabrication) |
|---|---|---|---|
| **DAG01** | Source Code Diagnostics | Exact file path, line range, AST/grep match | Reject findings without line-level code evidence and reproduction case. |
| **DAG02** | Database & RPC Diagnostics | Disposable Postgres catalog query output | Verify RLS, `SECURITY DEFINER`, `search_path`, and grants from live `pg_catalog`. |
| **DAG03** | Cybersecurity Diagnostics | HTTP response code, headers, redacted event log | Confirm fail-closed denial; never store secret values or raw query tokens. |
| **DAG04** | AI Workforce Diagnostics | `workforceMatrix.ts` + gateway test output | Distinguish deterministic local handler from live commissioned model (`0/61`). |
| **DAG05** | Tax Workflow Diagnostics | Stage gate test output + DB row snapshot | Verify all 18 gates refuse malformed evidence and unauthorized skips. |
| **DAG06** | Regulatory Compliance Diagnostics | Policy artifact hash + CPA/counsel sign-off status | Never auto-certify Circular 230, §7216, or IRS MeF readiness without human signature. |
| **DAG07** | Portal Diagnostics | Playwright E2E result per role profile | Require fresh commit-bound run; label unrun profiles `UNTESTED`. |
| **DAG08** | CI/CD Diagnostics | GitHub Actions run ID, commit SHA, job conclusion | Record exact SHA and every failed/skipped job; never reuse stale run results. |
| **DAG09** | Migration & Recovery Diagnostics | Manifest SHA-256 + rollback + restore counts | Confirm zero data loss on rollback refusal and exact row counts on round-trip. |
| **DAG10** | Executive Diagnostic Intelligence | Rollup computed strictly from DAG01–DAG09 outputs | Every finding must carry `evidence`, `severity`, `confidence`, `root_cause`, `affected_requirement`, `recommendation`, `human_approval_status`, `regression_verification`. |
