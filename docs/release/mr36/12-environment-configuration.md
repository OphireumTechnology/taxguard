# 12. Environment configuration (MR36)

One file, `src/server/config/environmentRegistry.ts`, lists every setting with its class, whether it is secret, and what it does. `.env.example` is generated from it (`npx tsx scripts/generate-env-example.ts`). A test fails if server code reads an unlisted name or the example file is out of date. The registry holds names only, never values.

| Class | Count |
| --- | --- |
| Production required | 8 |
| Staging required | 10 |
| Optional | 28 |
| Provider-dependent | 43 |
| Development-only, forbidden in staging and production | 30 |
| Set by the host | 10 |
| Deprecated | 8 |
| **Total** | **137**, of which 42 are secret |

MR35 counted 114 names because it looked only at direct reads in server code. The registry also includes browser build settings, staging checks and retired names.

- **Staging** refuses all 30 development-only settings (before: 15).
- **Production** logs the names of development-only settings that are present, but still starts. Refusing could stop a running service, so that is an owner decision.
- **D37** holds: local sign-in is refused in production whatever the setting says.

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 09.01 | Configuration registry with classification | COMPLETE AND VERIFIED | 137 settings; `environmentRegistry.ts` |
| 09.02 | `.env.example` with placeholders and explanations | COMPLETE AND VERIFIED | Generated; a test fails on drift |
| 09.03 | Staging validation | COMPLETE AND VERIFIED | 30 development-only settings refused |
| 09.04 | Production startup validation | PARTIALLY IMPLEMENTED | Development-only settings are reported, not refused |
| 09.05 | D37 cannot be bypassed by configuration | COMPLETE AND VERIFIED | `localAuthProductionRefusal.test.ts` |
