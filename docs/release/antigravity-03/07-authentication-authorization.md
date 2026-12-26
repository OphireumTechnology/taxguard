# 07 — Authentication & Authorization

## Controls Verified

- **Session verification (`authMiddleware.ts`):** Signed token format check (`timingSafeEqual`), hashed token lookup, active-identity check, idle/absolute timeout revocation, rolling 30-min idle extension capped at absolute expiry. Now fails closed with `401 SESSION_INVALID` on non-finite timestamps (`AG-D009`).
- **Password hashing DoS protection:** `MAX_PASSWORD_LENGTH = 1024` enforced consistently in:
  - `src/server/security/authSecurity.ts` (`hashPassword`, `verifyPassword`) — `AG-D004`
  - `src/server/routes/authRoutes.ts` (`POST /register`) — `AG-D004`
  - `src/server/auth.ts` (`hashPassword`, `verifyPassword` PBKDF2) — `AG-D012`
  - `src/server/middleware/auth.ts` (`hashPasswordScrypt`, `verifyPasswordScrypt`) — `AG-D012`
  - `src/server/routes/auth.routes.ts` (`change-password`, `reset-password`) — `AG-D012`
- **Minimum password length discrepancy (`AG-D014` — Owner Decision):**
  - `8` chars: `src/server/routes/auth.routes.ts` (lines 813, 883), `src/server/routes/authRoutes.ts` (line 199)
  - `12` chars: `src/server/routes/clientRegistration.routes.ts` (line 75), `src/server/routes/localExperimentalAuth.routes.ts` (line 430), `src/server/routes/staffAccess.routes.ts` (line 129)
  - No unilateral change made to avoid breaking existing accounts.
- **Role & assignment enforcement:**
  - `GET /onboarding/queue` & `GET /stage-one/queue`: now filtered via `assignedClientFilter` (`AG-D001`).
  - `GET /ai-governance/control-center?view=decisions`: now filtered via `assignedClientFilter` (`AG-D002`).
  - `GET /ai-governance/control-center?view=security-events`: now requires `isAdminRole` (`AG-D002`).
  - `POST /staff-access/recovery`: now validates non-client member existence in caller tenant (`AG-D008`).
- **Production Auth Boundary:** Local password login endpoints return `410 SUPABASE_AUTH_REQUIRED` in production; staff AAL2 MFA required for production dashboards.
