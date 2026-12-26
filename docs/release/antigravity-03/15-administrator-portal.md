# 15 — Administrator & Super Administrator Portal Verification

- **Feature inventory:** 10 features tracked in [portal-features.csv](portal-features.csv) (8 Administrator + 2 Super Administrator): 7 implemented & verified locally, 1 partially verified (duration/deadline reports), 2 blocked by owner approval (R9 member role change matrix, R8 super-admin production console).
- **Repairs affecting Admin/Super-Admin Portal:**
  - `AG-D002`: `GET /ai-governance/control-center?view=security-events` now requires `isAdminRole` (`403 AUDIT_ADMIN_REQUIRED` for non-admin staff).
  - `AG-D008`: `POST /api/staff-access/recovery` now validates target `uid` is an existing non-client member in the caller's tenant and reads authoritative `email` from `taxguard_identities`.
  - `AG-D005`: `GET /api/jobs` validates `limit` (1–100) and `offset` (0–10,000); `POST /communications/.../status` allowlists `OPEN`/`CLOSED`/`ARCHIVED`.
  - `AG-D011`: Security event denial logs strip query strings from `details.path`.
- **Open operational item:** R23 (one-time 20s intermittent audit log screen stall; root cause remains unproven, monitored by `slowRequests` middleware).
