# 26. Speed and accessibility

One computer, local database. A hosted system must be measured again.

| People at once | Result |
| --- | --- |
| 1 | 33 requests per second, 95% within 33 ms, errors: 0 |
| 10 | 853 requests per second, 95% within 16 ms, errors: 0 |
| 50 | 974 requests per second, 95% within 62 ms, errors: 0 |
| 150 | 981 requests per second, 95% within 177 ms, errors: 0 |

A diagnosis of the complete, empty local database took about 50 milliseconds.

| Accessibility | Result |
| --- | --- |
| One main part on each page, names of buttons, keyboard | Automatic tests passed |
| Page of the diagnostics | Automatic test passed, wide and narrow screen |
| Test by a person with a screen reader | **Not done** |
