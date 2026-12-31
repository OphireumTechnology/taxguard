# 11. Provider readiness (MR36)

**No provider is commissioned.** Every integration is off by default and refuses to work without its settings. No taxpayer data was sent anywhere.

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 08.01 | Electronic signatures | BLOCKED BY PROVIDER | Interface, callback check and sandbox double exist |
| 08.02 | Electronic filing | BLOCKED BY PROVIDER | Same; needs EFIN/ETIN and IRS testing |
| 08.03 | OCR | BLOCKED BY PROVIDER | Adapter exists, off |
| 08.04 | Malware scanning | BLOCKED BY PROVIDER | Signed client exists; uploads stay quarantined |
| 08.05 | Document storage | BLOCKED BY PROVIDER | Adapter exists; hosted bucket not checked |
| 08.06 | Email | BLOCKED BY PROVIDER | Sender exists, off |
| 08.07 | SMS | NOT IMPLEMENTED | No adapter; owner to decide whether it is wanted |
| 08.08 | Payments | BLOCKED BY PROVIDER | Sandbox only |
| 08.09 | Bank data | NOT IMPLEMENTED | No adapter; owner to decide |
| 08.10 | AI model providers | BLOCKED BY PROVIDER | Gateways exist, off |
| 08.11 | Alert delivery | NOT IMPLEMENTED | Alerts are logged; nothing sends them to a person |
| 08.12 | Consistent interface: authentication, callback verification, replay, idempotency, redacted logs | PARTIALLY IMPLEMENTED | Complete for signature and filing, partial elsewhere |
| 08.13 | Circuit breaking | NOT IMPLEMENTED | No circuit breaker exists |
| 08.14 | Uncommissioned integrations stay off | COMPLETE AND VERIFIED | Validator and tests |

The detail per integration (callback signature, retry, monitoring) is in `docs/release/mr35/09-external-integration-readiness.md`; that code did not change.

## Business decisions

| Provider | Needed for the first release? | Owner action |
| --- | --- | --- |
| Identity and MFA (Supabase) | Yes | Staging project |
| Malware scanning, document storage | Yes, to accept client files | Choose a scanner; allow a bucket check |
| Email | Yes, for invitations and recovery | Sending domain and provider |
| Electronic signature | Only for stage 11 | Contract |
| Electronic filing | Only for stage 12 | EFIN/ETIN, transmitter, IRS testing |
| Alert delivery | Yes, before real clients | On-call person and channel |
| OCR, payments, bank data, SMS, hosted AI | No | Decide per product scope |
