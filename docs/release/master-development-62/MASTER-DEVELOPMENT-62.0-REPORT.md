# TaxGuard Master Development 62.0 — Unified integration and traceability recovery

Status: **review-only candidate; NO-GO for staging/production**. Synthetic and disposable systems only. No proposal approval, hosted database mutation, deployment, provider activation, live filing or payment.

## Provenance and integration

| Source | Pinned commit | Treatment |
| --- | --- | --- |
| Protected main | `2a63192bdf294de1d1508c0b366cffff1d3fdf93` | Comparison only; unchanged |
| Claude MR60 | `b14cdd8627ebf52cea5cfa93d654f0c6e2211978` | Actual integration parent; preserves repeated-request proposal 20270101160000 and rollback |
| Antigravity MR61 | `64a37f5ae5598fbdc90b2306ef4a8a00ff493e7b` | Selected three durable slices, original release evidence, RPC access inventory, router registration and DAG additions |
| A32 | `7af980e6eb25a9808c2deaec71c520152477733c` | Integrated via A33 descendant; prior hosted run 53139959393 passed |
| A33 | `df00874db00b89e83da688fb639f994634628245` | Integrated with recorded-facts contract correction; prior hosted run 53146720972 failed that contract |

No wholesale snapshot replacement. The original MR61 commit's evidence inventory was stale for `docs/release/master-dev-61/MASTER-DEVELOPMENT-61.0-REPORT.md`: inventoried 3658 bytes, SHA-256 `67d4b9a34476a7dc75abceef718f75a98e8d07285b0f7eae1c2495a32f45bf20`; actual 3909 bytes, SHA-256 `96b22b9b942f27c4ac9190a37d6a8140bec4463467e1b1b0eff1282da4fcd6e1`. Preserve the historical report and regenerate the inventory from current source. Integrity checks now identify the drifting path and verify normalized byte size as well as SHA-256.

Three MR61 proposals 20270101130000 (case resolutions), 20270101140000 (case monitoring), 20270101150000 (operations requests) precede the preserved Claude repeated-request proposal 20270101160000. They add 11 RPC/HTTP operations in three gated routers. Review-only migrations and rollback scripts remain separate from permanent hosted schema. Monitoring and operations-request replay now rejects changed due dates, priority and description instead of silently returning the earlier record; regressions assert exact replay and conflicts. A33 with understated recorded counts or incomplete mandatory numeric input omits the risk score, rather than emitting a null score; existing recorded-facts tests remain intact. All advisory evidence and independent human review guards remain in force. A39 remains reserved.

## Requirement reconciliation

Both registers have exactly 230 unique IDs with a one-to-one match; see `requirements-crosswalk.csv`. This is a definition reconciliation, not a reclassification or a release acceptance claim.

| Measure | Numerator / denominator | Percent | Definition |
| --- | ---: | ---: | --- |
| Strict traceability source implementation | 130 / 230 | 56.52% | 60 implemented and validated + 70 implemented but insufficiently tested |
| Claude built source | 198 / 230 | 86.09% | Historical register's built=yes; 21 part, 11 no |
| Claude locally verified | 168 / 230 | 73.04% | Tests referenced by each row passed at historical commit 7b75abf4b37c7fae645f11df8ed6707c671f571e, not MR62 acceptance |
| Strict automated validation | 60 / 230 | 26.09% | Strict implemented-and-validated classification |
| Independent hosted acceptance | 0 / 230 | 0% | No owner acceptance implied by local tests or CI |

All 130 strict implemented rows are among the 198 Claude-built rows. The difference of 68 Claude-built rows includes 57 policy/approval-classified rows and 11 strict missing/incomplete rows; no external-infrastructure-classified row is counted as fully built in Claude's register. The strict register's 68 policy-classified rows and 8 external-infrastructure rows describe classification totals, not the marginal difference. Do not average the measures or upgrade a blocked row based solely on the presence of source code.

## Verification and release boundaries

Regenerate and verify the migration execution, staging, version mapping, review and traceability manifests against this single source tree. The full verification matrix must be run on the exact committed candidate; results on historical commits are not transferable. Local suite logs and hosted CI results must be attached/referenced by the draft PR when available. Owner decisions remain outstanding for schema cutover and rollback, credential incident recovery, CPA/rule approval and live-provider acceptance. `OWNER_APPROVED_PROPOSALS` stays empty. No direct push to main.
