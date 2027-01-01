# 10. The page "Diagnostics"

| The page shows | Where it comes from |
| --- | --- |
| Program, database, sign-in, scanner, services | The running server |
| Results by subject | The last diagnosis |
| Open findings by weight, with version and effect | The stored findings |
| What waits for a person: approvals, agent results | Counted in the database, own practice |
| Last repair steps | The history of the findings |
| Failed checks, missing migrations | The record of the running commit |
| Release blockers | The gap list |

There is no overall score. What nobody measured says "Not measured".

| Browser test | Result |
| --- | --- |
| Two administrators, from detection to a refused verification | Passed |
| Wide and narrow screen, automatic accessibility test | Passed |
| Administrator with the local development sign-in | Stays signed in; the page explains why it is closed (D138) |

In production the page stays **closed** until its migrations are approved. Acceptance by the owner is missing.
