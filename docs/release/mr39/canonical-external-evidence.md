# MR39 — Canonical external evidence and filing preparation

**Review only · local synthetic validation · production release remains NO-GO.**

## Scope

This proposal builds on canonical Stage 10 authorization and Stage 11 signature packages, not the older local-only integration tables. It does not decide D13 on the owner's behalf. It records receipt references and hashes, independent manual attestations/rejections, and an immutable filing-preparation metadata record. This is deliberately **not** electronic signature validation, an e-file submission, government acknowledgment, or certification.

- Four private RLS-enabled tables; no table grants to client or service roles. Four narrowly scoped service-role RPC entry points; internal functions are not executable by API roles.
- An owner-administered, versioned provider commission per tenant and kind; no default provider, no configuration RPC or seeded policy. An immutable new commission revision can disable a provider and invalidates eligibility immediately when re-read.
- The owner must approve the separate RETURN_EXTERNAL_EVIDENCE policy and case designations. The preparer cannot record/review/prepare; a different designated person reviews each receipt. Recent durable AAL2 session is required for each write.
- Receipt records pin tenant, package, exact forms hash, signer, provider commission and receipt SHA-256. Receipt IDs refer to unique per-signer provider events, never a generic envelope ID. Replays are idempotent only for matching inputs and actor; conflicting reuse is refused. A rejected receipt may be replaced with a new receipt, but an attestation is immutable. Replacing an already-attested signer or provider needs a new authorized signature package.
- Filing preparation needs every named signer independently attested under the current signature provider, plus the current filing provider commission and explicit preparation-only acknowledgement. No transport or legal acceptance is inferred. All return use remains blocked; client portal still indicates electronic signing is unavailable.
- Stale authorization, withdrawal, consent changes, inactive signer or provider configuration invalidate eligibility. A preparation cannot be silently repinned; a fresh package is required for different evidence or provider configuration.
- Four authenticated API routes and an optional staff review panel in the signature package form. The tax-engine production route stays closed until the entire approved schema and sentinel set is confirmed.

## Validation boundary

Disposable PostgreSQL exercises registration, two-person attestation, rejection, joint signers, wrong tenant/client, stale consent, disabled provider, idempotency, hash mismatch, missing/fresh-session controls, table and function privileges, immutable history, audit events, and rollback refusal when business history exists. The empty-schema rollback chain is rehearsed independently.

The receipt hash is supplied by an authorized staff member, not verified against provider bytes. A manual review is a human attestation, not proof the provider signed anything. No real provider data, tax return, secret, Supabase project, Railway service or DNS configuration was accessed or changed. Browser acceptance and live provider integration remain unverified.

## Next acceptance gates

1. Owner selects D13 canonical model and approved provider(s), criteria, retention, professional policy and separate approval for staging proposal batches.
2. Validate canonical provider adapter in an isolated staging project with authentic signed-event verification, replay prevention, reconciliation and timeout/unknown-outcome handling. Verify all signers and exact artifact hash using provider-side data.
3. Implement independently authorized transport reservation, government receipt and acknowledgment/rejection handling against commissioned provider sandbox; do not use legacy local workflow as authority.
4. Confirm staff and client portal browser acceptance, hosted schema/RLS, tenant-isolation, backups/restore and deployment rollback; independent professional and security sign-off before release.
