# 8. AI security

**No AI model is connected, and no text of a client has left the system.** We tested the protections with made-up data.

| Way in | State |
| --- | --- |
| Agents (61 defined, 0 in use) | One filter, then a second check before a model |
| Governed connection to OpenAI or a local model | **New:** last check directly before sending (D120). Refuses to send outside tests |
| Older OpenAI helper | Sends only numbers of items, never text. Not connected to a production route |
| Gemini | Switched off in the code |
| Free text for the assistant | Same filter; the answer says "not configured" |
| Documents, text recognition | No service. Proposed values need a person |
| Knowledge base | Reads only a status file; no client data |
| Instructions hidden in documents | Refused or treated as data |

## Filter, with 27 made-up secrets

| | Before | Now |
| --- | --- | --- |
| Found | 14 of 27 | 26 of 27 |

New: Google sign-in secrets, Slack and Supabase tokens, database addresses with a password, passwords, bank accounts, IBAN, and taxpayer numbers written digit by digit.

**Not found:** a number that was encoded on purpose. A filter cannot find everything. The first protection is that agents get references and counts, not documents.

Ordinary texts, for example "ledger account 1010", still pass.
