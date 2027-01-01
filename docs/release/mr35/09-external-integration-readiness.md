# 9. External integration readiness report (MR35)

**No external provider is commissioned, and none is sandbox-certified with the provider.** Nothing in this repository shows that a return was signed, transmitted or accepted. Nor does it show that a message was delivered or that a document was scanned or read by a commissioned engine. The code never simulates a successful real-world signature or filing. The local sandbox doubles are refused in production and in staging. Their records never satisfy Stage 13.

The per-integration table from MR34 (`docs/release/mr34/external-integration-readiness.md`) still holds. This report adds MR35's changes and the four properties the directive asks about.

## Status by integration

| Integration | Callbacks verified | Authentication | Retry policy | Monitoring (MR35) | Fail-closed | Sandbox / production certification |
| --- | --- | --- | --- | --- | --- | --- |
| E-signature (Form 8879) | HMAC-SHA-256 over the raw body, 5-minute freshness, timing-safe compare, replay-safe (tested) | Staff only, current Stage 10 approval | One send per package, row-locked reservation. Nothing is re-sent automatically. | `SIGNATURE_REQUEST_STUCK`: a request reserved more than 15 minutes ago | `INTEGRATION_NOT_CONFIGURED` / `CALLBACK_NOT_CONFIGURED` without settings | Local double only / none |
| IRS e-file (MeF) | Same signature scheme; one acknowledgement per submission | Reviewer who did not prepare the return; signed return only | A lost provider answer is **never** re-sent; it is audited and must be resolved by a person | `FILING_TRANSMISSION_UNCONFIRMED`: a transmission without a confirmed answer | Same | Local double only / none. Needs EFIN/ETIN and the MeF ATS. |
| Email | n/a | Provider key (unset) | Provider's own | Health reports configured or not | Client notices are in-app only, `NOT_CONFIGURED` | None |
| SMS | n/a | No provider in code | n/a | n/a | The notification orchestrator answers `NOT_CONFIGURED` | None. A provider is an owner decision. |
| OCR (Document AI) | n/a | Service account (unset) | n/a | n/a | Off unless `TAXGUARD_OCR_ENABLED`; extracted values need staff review | Local heuristic only / none |
| Malware scanning | Signed requests (`AuthenticatedMalwareScanner`) | Callback secret | n/a | n/a | Uploads stay quarantined without a scanner; the fake scanner is refused in staging | None |
| Storage | Signed URLs, private bucket | Service role | n/a | n/a | 25 MiB cap, content sniffing | Hosted bucket policy not verified |
| AI providers | n/a | Keys (unset) | Bounded retries in A00, rechecked against governance (tested) | Kill switches | Advisory only, human approval required; off by default | Local deterministic handlers only / none |
| Tax reference data | n/a | n/a | n/a | n/a | Unsupported years refused with `TAX_YEAR_UNSUPPORTED` | 2025 figures need CPA confirmation |

## What MR35 changed

| Change | Commit | Command | Result |
| --- | --- | --- | --- |
| `integrationBacklog` with the `filing` health probe, and three alert conditions with counts only | `2ade4e09` | `npx vitest run src/tests/operationalAlerts.test.ts src/tests/mr34SignatureAndFiling.test.ts src/tests/healthEndpoints.test.ts` | 15/15 passed |
| `signature_requested_at`, so a stuck request is measured from the request and not from the approval | `2ade4e09` | same | same |
| Staging validator refuses the sandbox doubles (`TAXGUARD_INTEGRATIONS_MODE=sandbox`), unknown modes, short or reused callback secrets, and unknown rate limit stores | `2ade4e09` | `npx vitest run src/tests/stagingEnvironmentValidator.test.ts` | passed (included in 60/60 at `956a95dc`) |

## Approvals and commissioning required

1. A provider contract and sandbox certification for each integration. For e-file that means IRS enrolment (EFIN/ETIN), a transmitter and the MeF Assurance Testing System. These are owner actions, and the repository cannot produce them.
2. A sending domain (SPF, DKIM, DMARC) and an email provider; an SMS provider if SMS is wanted.
3. Data-processing terms before any client data reaches a hosted AI or OCR model.
4. CPA confirmation of the 2025 tax figures.
5. A person and a channel to receive the new alerts.
