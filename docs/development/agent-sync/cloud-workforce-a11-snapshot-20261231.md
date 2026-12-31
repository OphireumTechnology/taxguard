# Cloud workforce: A11 snapshot authorization (2026-12-31)

Status: scoped intent; review only.

Baseline: 7b777d94c497b4219e8d2e355402c851bf6b3fd1 (A10 claim authority review, atop A09 d2d3f738e1827b9a5426fca932ad9b17dd0307de). Main: 2a63192bdf294de1d1508c0b366cffff1d3fdf93. Protocol: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d. Claude record: 4fdf8ebf5fa3786191532aba11ed21b24384c195; MR50: c0c60522ce97e6132e0a973cc11eb3b2fceeca20. Antigravity record: 67d214f8af690242a3f920b87fc688a9e5266a28; Phase 3: a34640d9c87d3195826cf20e312f038078c64be3.

Scope: only src/server/ai/workforce/a11EvidenceDraft.ts and A11 reader tests. Strengthen fresh tenant/actor/case/assignment and operation-specific stop checks at snapshot persistence and reconciliation boundaries. Preserve read-only preview, review-only evidence, bounded retries and no replay of ambiguous inserts. No API shape changes, no SQL/store changes, no design-system work. A39 reserved. Claude's unpublished timestamp fix is not copied. Coordination remains partial; unpublished commits and A10 hosted evidence not verified.

Expected verification: baseline regressions, fixed focused tests, existing reader regression; record environment and distinguish mocked adapter tests from hosted/database tests.
