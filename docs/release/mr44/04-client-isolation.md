# 4. Client isolation assessment

**No case was found in which a person could reach the data of a client they may not see.** The faults below mixed clients on the screen of a person who may see both.

| Situation | Result | Test |
| --- | --- | --- |
| Another client is opened before the first answers | Late answer dropped | `22-late-answers`, `24-client-switching` |
| Another tax year is chosen while an entry is sent | Old year does not come back (D99) | `03-ledger-b2t-cases` |
| A value is accepted while another document is opened | Belongs to its own document (D100) | `24-client-switching` |
| Appointment, conversation | Belongs to the open record (D101) | `24-client-switching` |
| Note, task or reason not yet saved | Cleared for the next client (D102) | `24-client-switching` |
| Filter changed during a save; further pages | The list fits the filter (D109) | `24-client-switching` |
| Invoice | Goes to the opened client only (D92) | `22-late-answers` |
| Another person signs in on the same browser | Nothing of the first person remains | `15-phase12c-recovery` |

## The server decides alone

| Check | Result |
| --- | --- |
| Requests to the database functions by people without the right: other practice, other client, wrong role, unknown person | 17,952 |
| Answered wrongly | 0 |
| By function | 28 passed with listed exceptions, 234 unauthorized access denied, 19 not applicable with justification, 3 answered without client data |
| Attack test of the routes, findings | 0 |

A repeated request is recognised by its own key; the key belongs to one practice and one person. Answers with client data are marked as not to be stored by the browser.

**Limit:** the old screens that no page opens (R24) were not repaired.
