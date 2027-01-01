# Addresses of the server

Counted again from `docs/development/production-route-inventory.json`.

| Kind | 57.0 | 60.0 | In production |
| --- | --- | --- | --- |
| DURABLE | 44 | 44 | Answers from the database |
| STATELESS | 3 | 3 | Answers, stores nothing |
| DIAGNOSTIC | 14 | 14 | State of the system |
| VOLATILE_REFUSED | 145 | 145 | Refused: would keep data only in memory |
| DURABLE_GATED | 31 | 34 | Ready, waits for approval |
| PROVIDER_REFUSED | 1 | 1 | Refused: waits for a provider |
| RETIRED | 13 | 13 | Switched off for good |

The table above counts the addresses that the server knows without an approval. The table below also counts those that appear only when a proposal is approved (`AFTER_RELEASE`), and looks at the addresses inside each group one by one. So the two must not be compared line by line. List: `data/api-addresses.csv`.

| State | Number |
| --- | --- |
| AFTER_RELEASE | 269 |
| VOLATILE_REFUSED | 145 |
| DURABLE | 44 |
| DURABLE_GATED | 32 |
| DIAGNOSTIC | 14 |
| RETIRED | 13 |
| STATELESS | 7 |
| PROVIDER_REFUSED | 1 |

## The refused addresses

They stay refused on purpose. They belong to the old pages and would lose data at a restart. No page that people can open in production calls one. Their work is done by the stored addresses, which open when their proposal is approved.

## New addresses

| Address | Who | Opens with |
| --- | --- | --- |
| `/me/changes`, `/me/changes/:id/withdraw` | The client, for the own profile | Proposal 20270101090000 |
| `/changes`, `/changes/:id/decision`, `/clients/:id/changes` | Practice manager, or staff of the client to read | Proposal 20270101090000 |
| `/evidence`, `/journal-entries/:id/evidence`, `/evidence/:evidenceId/remove` | Accountant, reviewer and bookkeeper of the client | Proposal 20270101100000 |
| `/api/cases/:id/exceptions`, and `/answer`, `/return`, `/close` of one point | Team of the case and practice manager | Proposal 20270101120000 |

A bookkeeper sees only the names of bank statements and business records.
