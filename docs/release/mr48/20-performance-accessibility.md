# 20. Speed and accessibility

One computer, local database. A hosted system must be measured again.

| People at once | Result |
| --- | --- |
| 1 | 35 requests per second, 95% within 33 ms, errors: 0 |
| 10 | 805 requests per second, 95% within 17 ms, errors: 0 |
| 50 | 900 requests per second, 95% within 67 ms, errors: 0 |
| 150 | 790 requests per second, 95% within 221 ms, errors: 0 |

| Accessibility | Result |
| --- | --- |
| One main part on each page, names of buttons, keyboard | Automatic tests passed |
| New part of the case | Every field has a name; messages are read aloud |
| Test by a person with a screen reader | **Not done** |
