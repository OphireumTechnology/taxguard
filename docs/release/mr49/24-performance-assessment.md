# 24. Speed and accessibility

One computer, local database. A hosted system must be measured again.

| People at once | Result |
| --- | --- |
| 1 | 35 requests per second, 95% within 39 ms, errors: 0 |
| 10 | 655 requests per second, 95% within 21 ms, errors: 0 |
| 50 | 752 requests per second, 95% within 82 ms, errors: 0 |
| 150 | 712 requests per second, 95% within 260 ms, errors: 0 |

A diagnosis of the complete, empty local database took about 50 milliseconds.

| Accessibility | Result |
| --- | --- |
| One main part on each page, names of buttons, keyboard | Automatic tests passed |
| Page of the diagnostics | Automatic test passed, wide and narrow screen |
| Test by a person with a screen reader | **Not done** |
