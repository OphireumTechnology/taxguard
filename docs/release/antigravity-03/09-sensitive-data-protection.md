# 09 — Sensitive Data Protection

## AI Sensitive-Content Filter (`src/server/ai/sensitiveContent.ts`)

| Pattern Class | Before (`c06bd13e`) | After (`AG-D003`) | Regression Verified |
|---|---|---|---|
| Lowercase IBAN (`de89 3704 ...`) | **Missed** (case-sensitive regex) | **Blocked** (`BANK_ACCOUNT`) | Yes |
| Hyphenated IBAN (`DE89-3704-...`) | **Missed** (space-only strip) | **Blocked** (`BANK_ACCOUNT`) | Yes |
| Alphabetic `password=...` (≥12 chars) | **Missed** (digit required) | **Blocked** (`CREDENTIAL`) | Yes |
| Alphabetic `api_key:` / `client_secret=` (≥8 chars) | **Missed** (digit required) | **Blocked** (`CREDENTIAL`) | Yes |
| 13–14 digit JS numeric card (`4000000000006`) | **Missed** (15–16 digits only) | **Blocked** (`PAYMENT_CARD`) | Yes |
| Ordinary prose (`the password is incorrect`, invalid IBAN `GB12 ABCD ...`) | Allowed | Allowed (0 false positives) | Yes |

Residual known limitation: intentionally obfuscated/encoded payloads (e.g., Base64 or split across turns) are not detected by pattern matching; primary defense remains sending metadata/references only to models.

## Security Event Logging (`AG-D011`)

- All 6 denial event emissions in `src/server/middleware/authMiddleware.ts` now log `req.path` instead of `req.originalUrl`, preventing query-string tokens/parameters from persisting in `taxguard_ai_security_events`.
- Secret scan across the working tree and build artifacts: **0 findings** (excluding 2 historical `google_api_key` alerts tracked under R1).
