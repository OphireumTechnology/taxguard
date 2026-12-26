# 28 — Release Blockers Register

Full CSV register: [release-blockers.csv](release-blockers.csv). No blocker was silently closed.

| ID | Priority | Blocker | Owner | Environment Blocked |
|---|---|---|---|---|
| **R1** | P0 | Two exposed Google API keys in git history (2 open GitHub secret-scanning alerts confirmed) | Owner | Staging, Production |
| **R2** | P1 | D13 authoritative database architecture undecided | Owner | Staging, Production |
| **R3** | P1 | 20 production route groups closed (no approved proposals) | Owner | Staging, Production |
| **R4** | P1 | Missing canonical production functions for Stages 12–18 | Engineering (after D13) | Production |
| **R5** | P1 | Staff access API closed in production (`HC7` policy + approvals) | Owner | Staging, Production |
| **R6** | P1 | No staging environment, live providers, or external pentest | Owner | Staging, Production |
| **R7** | P1 | 2025 federal/state tax rules unconfirmed by CPA | CPA | Production |
| **R11** | P2 | Retention, legal hold, and consent policy missing | Owner & Counsel | Production |
| **R18** | P2 | `main` branch protection does not require approving review | Owner | Production |
| **R20** | P3 | Per-user request rate limit is process-local | Owner & Engineering | Non-blocking (scale) |
| **R23** | P2 | Intermittent 20s audit log screen hang (root cause unproven) | Engineering | Non-blocking (monitored) |
| **R30** | P2 | 2026 tax rules and forms absent | CPA & Engineering | Production (2026 season) |
| **R31** | P2 | AI advice authorization conflict (flagged in prompt; verify with Claude MR48/A09 branch) | Owner & Engineering | Production |
| **AG-D014** | Medium | Password minimum length inconsistency (8 vs 12 chars across routes) | Owner | Non-blocking (policy) |
