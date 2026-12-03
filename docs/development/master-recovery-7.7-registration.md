# TaxGuard AI Master Recovery 7.7

Baseline `6e82691d7ceda2d8e78de8e29edc09a86664b314`.

## Registration flow

The public registration form submits to Supabase Auth. Initial confirmation and resend both use `/portal/login`, which leaves the fragment available for the provider token. Without a provider session, the form waits for email verification. With a provider session, the browser posts the access token to the TaxGuard API. The server verifies it against Supabase, checks membership and MFA, and uses its configured tenant.

When durable Stage 01 is enabled, the service-role registration RPC provisions the identity, active membership, permanent client ID and initial owned draft in one database transaction. Replaying with the same verified identity keeps the same client ID and any existing dossier progress. Clients read and save their own dossier through `/api/stage-one/me`. The session bridge logs a failure stage, controlled error code and request reference. It excludes provider messages, access tokens and taxpayer details.

## Release prerequisites

- Confirm the intended Railway service and the explicit HTTPS `VITE_API_BASE_URL` in the Pages build. Publish only the intended project's public Supabase URL and public key.
- In the intended Supabase Auth project, confirm the canonical site URL, email confirmation policy and mail delivery. Allow `https://destriataxservices.com/portal/login` and verify a real confirmation and resend using a designated test inbox before production sign-off.
- Review and apply the required client identity and Stage 01 SQL prerequisites, followed by the registration wrapper, through the approved migration workflow. Verify the service-role-only RPC grant and the dossier table's RLS. The connected TaxGuard and taxguard-staging-pr83 projects both lacked the identity RPC, dossier table and wrapper when inspected read-only.
- Enable `TAXGUARD_STAGE_ONE_STORE=durable` on the intended Railway service only after verifying the schema. Stage 01 submission still requires approved tenant consent, and staff approval still requires an independently verified identity document.

No migration was executed against the connected Supabase projects. The browser and database suites use synthetic data and local infrastructure.

## Public production observations

The live Pages bundle uses `https://api.artaxserv.com`, whose public DNS points to Render. The health check returned HTTP 200 on retry, readiness returned HTTP 503, and the registration CORS preflight from the canonical Destria origin returned HTTP 403. The Pages rewrite preserves the confirmation fragment. The live bundle's Supabase project was listed as inactive. This service path cannot support production sign-off until the intended provider targets and authorized callback are verified.
