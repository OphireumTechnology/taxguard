# MR34 Phase 8: external integration readiness

**No external provider is commissioned or verified.** Everything below runs either against local test doubles or not at all. Nothing in this repository is evidence that a return was signed, transmitted or accepted, that an email was delivered, or that a document was scanned by a commissioned engine.

| Integration | What exists in code | Test double | Production state | Needed before go-live |
| --- | --- | --- | --- | --- |
| **E-signature (Form 8879)** | `src/server/integrations/signatureAndFiling.ts` (new in MR34):<br>• request only for the current Stage 10 approval, staff only<br>• row-locked reservation and one send per package<br>• HMAC-SHA-256 callback over the raw body, 5-minute freshness, timing-safe compare<br>• replay-safe; a newer approval voids the signature<br>• the signer address is not copied into the audit trail<br>Routes: `/api/filing/clients/:id/signature/request` and `/api/integrations/signature/callback` (local app) | `SandboxSignatureProvider`, refused in production (`INTEGRATION_SANDBOX_IN_PRODUCTION`) | `PROVIDER_BLOCKED`; returns `INTEGRATION_NOT_CONFIGURED` unless `TAXGUARD_INTEGRATIONS_MODE=sandbox` | Provider contract (DocuSign/Dropbox Sign variables exist, unused), an adapter that implements `SignatureProvider`, KBA/identity rules for Form 8879, a callback secret from the provider, a Supabase port |
| **IRS e-file (MeF)** | Same module:<br>• transmit only a signed return, by a reviewer who did not prepare it<br>• a lost provider answer is never re-sent (`FILING_TRANSMISSION_UNCONFIRMED`) and is audited<br>• one acknowledgement per submission; a conflicting second answer is refused | `SandboxFilingTransmitter`. Its records carry `submission_mode = 'SANDBOX'` and `provider_configured = false`, so Stage 13 evidence can never be met by the sandbox (tested) | Blocked | EFIN/ETIN, IRS e-file application, MeF ATS testing, schema generation for the return, a transmitter adapter, the owner's decision on a direct or third-party transmitter |
| **Tax tables** | `federalStandardDeduction.ts` (2024–2026 standard deduction with sources); 2025 federal brackets in `taxCalculationEngine.ts` | n/a | Any other year is refused with `TAX_YEAR_UNSUPPORTED` | CPA confirmation of 2025 figures; 2026 brackets and wage base; state tables (none) |
| **Email** | `destriaMail.ts` (staff notices, only with `DESTRIA_STAFF_MAIL=enabled`); health reports `RESEND_API_KEY`/`SMTP_HOST` as configured or not | Client notifications are in-app only (`deliveryStatus = NOT_CONFIGURED`, tested) | Unconfigured | Sending domain (SPF/DKIM/DMARC), provider account, retention rules for message content |
| **Document intelligence (OCR)** | `ocrProvider.ts`: `LocalHeuristicOcrProvider`, `GoogleCloudDocumentAiProvider`, `ProductionOcrAdapter`, provenance validation | Local heuristic provider | Off unless `TAXGUARD_OCR_ENABLED`; extracted values need staff review before they count | Document AI processor commissioning, data-processing agreement, accuracy acceptance on synthetic samples |
| **Malware scanning** | `AuthenticatedMalwareScanner` (signed requests), `MalwareScanner` interface | `FakeScanProvider` in tests | Uploads stay `SCAN_PENDING`/quarantined without a scanner | Commissioned scanner endpoint and key |
| **Storage** | `SupabaseVaultStorage` (private bucket `taxguard-vault`, signed URLs, content-type sniffing, 25 MiB cap) | In-memory `VaultStorage` in the vault and request tests | Bucket policy not verified on hosted | Hosted bucket check (read access), retention and backup policy |
| **Bank reconciliation** | Ledger reconciliation with second-person finalization; QuickBooks client variables in `.env.example` | Synthetic statements | No bank feed integration | Owner decision on feed provider; none is built |
| **Payments** | `SandboxPaymentProvider`; idempotent payments that cannot exceed the balance | Sandbox | Stripe variables present, not wired to a live account | Stripe account, webhook secret, refund policy |
| **AI providers** | Local Ollama runtime (`TaxGuardModelfile`); OpenAI and Gemini gateways that need `OPENAI_API_KEY` / `GEMINI_API_KEY` (OpenAI cases also `TAXGUARD_OPENAI_CASES_ENABLED`), governance behind `TAXGUARD_AI_GOVERNANCE_ENABLED`; workforce A00–A60 is advisory-only, and regulated decisions need human review (`ai-workforce-matrix.md`) | Deterministic handlers in tests | Off without keys | Data-processing terms for any hosted model; owner approval before client data reaches one |
| **Shared rate limits** | `sharedRateLimit.ts` with SQL/RPC stores; proposal `20261221090000_taxguard_shared_rate_limits.sql` | Memory store | Memory store per instance until the migration is approved | Migration approval, `TAXGUARD_RATE_LIMIT_KEY_SECRET` in the hosted secret store |

## Evidence

- `src/tests/mr34SignatureAndFiling.test.ts` (5 tests) covers:
  - order of operations, role and maker-checker checks
  - callback signature, staleness and tampering
  - replays and conflicting acknowledgements
  - a lost transmission never being re-sent
  - sandbox providers refused in production
  - a new approval voiding the signature
  - sandbox records never satisfying Stage 13
- `src/tests/mr34SignatureAndFiling.http.test.ts` (1 test) runs the same flow over HTTP: authentication, a client refused, an invalid tax year, unsigned and wrongly signed callbacks, and the reviewer-only transmit.

## Settings added to `.env.example`

`TAXGUARD_INTEGRATIONS_MODE`, `TAXGUARD_SIGNATURE_CALLBACK_SECRET` and `TAXGUARD_FILING_CALLBACK_SECRET`. All are empty by default. With empty settings the routes answer `INTEGRATION_NOT_CONFIGURED`, and callbacks answer `CALLBACK_NOT_CONFIGURED`.
