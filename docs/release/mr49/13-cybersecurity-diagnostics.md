# 13. Security

This is our own check. It does not replace a test by an outside person.

| Area | Result |
| --- | --- |
| Exposed keys | **Open, critical** (report 29) |
| Secrets in files, commits since `main`, built website | None found |
| Requests to database functions without permission | 19,208, 0 answered wrongly |
| Data of another practice or client, also for the new parts | Refused |
| Own work: approving the own recommendation, verifying the own repair | Refused, on the screen and by the database |
| Changing the history of a finding | Refused by the database |
| A stored document whose bytes changed | Refused and recorded (D135) |
| Connection of the agents without encryption | Refused outside this computer (D134) |
| Two-step sign-in, sessions, recovery | Passed with a stand-in |
| Known weak packages | None of high or critical level |
| Electronic filing | Closed |

Not checked: a hosted system, real providers, an attack from outside.
