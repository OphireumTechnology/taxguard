# 06 — Security Assessment

This is an independent internal source-code and automated verification audit. It does **not** substitute for an external penetration test (R6).

## Legacy `SECURITY-REVIEW.md` Findings — Current Status

All 4 findings from the legacy `SECURITY-REVIEW.md` are **remediated** on PR #125 (`c06bd13e`):
1. `practice-operations.routes.ts` `GET /jobs` missing client filter — **Fixed**.
2. `stage-two-three.routes.ts` review routes missing assignment checks — **Fixed**.
3. `src/server/auth.ts` caller-supplied correlation header in denial logs — **Fixed** (`randomUUID()`).
4. `supabase/migrations/20261004000000_taxguard_private_storage_client_scope.sql` permissive policy composition — **Fixed** (`RESTRICTIVE` SELECT/INSERT/UPDATE/DELETE policies).

## New Security Findings Fixed (`AG-D001`–`AG-D013`, `AG-H001`)

- Eliminated unassigned-staff disclosure in onboarding/stage-one queues (`AG-D001`) and AI control-center `decisions` / `security-events` (`AG-D002`).
- Closed IBAN, alphabetic credential, and 13–14 digit card bypasses in AI sensitive-content filter (`AG-D003`).
- Eliminated unbounded password CPU/memory DoS across **all three** server password-hashing modules (`AG-D004`, `AG-D012`).
- Hardened `:tenantId` cross-tenant check, numeric query validation, thread status allowlist, and upload filename traversal stripping (`AG-D005`).
- Enforced member existence check on staff recovery and tenant scoping on dev rollover (`AG-D008`).
- Enforced fail-closed 401 on non-finite session expiry and removed `X-Powered-By` (`AG-D009`).
- Stripped query strings from security event denial logs (`AG-D011`).
- Added `printWindow.opener = null` on assistant print popup (`AG-H001`).

## Open External/Owner Security Items

- **R1 (P0):** 2 open `google_api_key` secret-scanning alerts confirmed on GitHub (history exposure; values never printed). Must be revoked and rotated by the Google Cloud owner.
- **R10 (P2):** Dependabot alerts unavailable / disabled on GitHub.
- **R18 (P2):** `main` branch protection does not require an approving review.
- **R6 (P1):** No external penetration test completed.
