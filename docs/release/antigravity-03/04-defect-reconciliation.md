# 04 — Defect Identifier Reconciliation

Claude's MR47 used `D122`–`D128` for different defects than the initial Antigravity audit. Every Antigravity finding has been reassigned to the non-overlapping `AG-D###` / `AG-H###` namespace.

| Original AG ID | New AG ID | Related Claude MR47 ID | Severity | Classification | Status |
|---|---|---|---|---|---|
| D122 | **AG-D001** | None (Claude D122 = internal note duplicates) | High | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D123 | **AG-D002** | None (Claude D123 = repeated drafts) | High | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D124 | **AG-D003** | None (Claude D124 = migration version map) | High | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D125 | **AG-D004** | None (Claude D125 = migration guide) | High | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D126 | **AG-D005** | None (Claude D126 = case note clear) | High | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D127 | **AG-D006** | None (Claude D127 = hardcoded 2025 defaults) | Medium | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D128 | **AG-D007** | None (Claude D128 = main landmarks) | Medium | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D129 | **AG-D008** | None | Medium | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D130 | **AG-D009** | None | Medium | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D131 | **AG-D010** | None | Medium | Confirmed unique defect | Fixed & verified (`e182598e`) |
| D132 | **AG-D011** | None | Low | Confirmed unique defect | Fixed & verified (`e182598e`) |
| Hardening | **AG-H001** | None | Low | Confirmed unique hardening | Fixed & verified (`e182598e`) |
| New (3.0) | **AG-D012** | None | High | Confirmed unique defect | Fixed & verified (this branch) |
| New (3.0) | **AG-D013** | None | Medium | Confirmed unique defect | Fixed & verified (this branch) |
| New (3.0) | **AG-D014** | None | Medium | Requires owner decision | Open (min-password 8 vs 12) |

Machine-readable register: [defects.csv](defects.csv). None of `AG-D001`–`AG-D013` were repaired upstream on `c06bd13e`.
