# 13 — Accountant & Bookkeeper Portal Verification

- **Feature inventory:** 14 features tracked in [portal-features.csv](portal-features.csv) (10 Accountant + 4 Bookkeeper): 9 verified locally, 1 partially verified (1120-S / 1065 entity returns), 2 blocked by owner approval (R12 record reviewed extraction as fact, R22 forms library role mismatch), 2 blocked by external providers (e-filing, bank/accounting sync).
- **Repairs affecting Accountant/Bookkeeper Portal:**
  - `AG-D001`: `GET /onboarding/queue` & `/stage-one/queue` restricted to assigned clients only for non-firm-wide staff.
  - `AG-D002`: `GET /ai-governance/control-center?view=decisions` restricted to assigned clients only.
  - `AG-D006`: Exact `toCents` decimal conversion, safe-integer enforcement, and rejection of `quantity: 0` on invoice lines.
  - `AG-D010`: Valid invoice PDF stream length, escaping, `xref`, and `startxref`.
  - `AG-D013`: `getOrCreateCase` re-reads persisted row on concurrent creation conflict.
