# A10 duplicate check: how contradicting expectations were settled

The A10 review branch and the integration branch expected different answers in a few places. In every case the
stricter or more exact answer was kept. No review, access or evidence rule was relaxed.

| Subject | One side expected | Other side expected | Settled |
| --- | --- | --- | --- |
| The answer to a saved decision is lost | Report the decision as unconfirmed | Read it back | Read it back once. The decision is never written a second time, and access is checked again first |
| The same decision request is repeated | Refuse as a conflict | Return the saved decision | Return the saved decision. Any other request for that result is refused as a conflict |
| A saved result was altered | Refuse the whole list of the case | Withhold that result | Withhold that result: no findings, sources, history or choices. A decision on it is refused (409), a repeat of its job too (503) |
| A document changed or cannot be read | Show the detailed reason and the history | Show a general reason | General reason, no history: neither source numbers nor the reviewer's words are shown without readable documents |
| Entered checksums | Compare them | Refuse them | Refuse them. Only documents the server loaded itself are compared |
| Who decides on A10 | Any other reviewer | The assigned reviewer | The assigned reviewer of the case, who is neither its preparer, its client nor the person who asked |
| Who decides on A11 | Any other reviewer | The assigned preparer | The assigned preparer (definition: `PREPARER`), if another person asked for the result |
| A decision A10 does not offer | `WORKFORCE_DECISION_NOT_PERMITTED` | `WORKFORCE_INVALID_DECISION_REQUEST` | `WORKFORCE_DECISION_NOT_PERMITTED`, as for every other agent |

Decisions on A10 stay closed (`A10_LIVE_DECISION_PENDING_OWNER_APPROVAL`) until the owner approves the reviewer policy.

Defects found on the way: the SQL that reads decision times had been damaged by a text replacement, so PostgreSQL
refused every A10 decision (`src/tests-db/a10DuplicateReview.db.test.ts` now runs it on a real database); the general
agent start stored A10 results in a form that could never be reviewed.
