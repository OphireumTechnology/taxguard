# 2. Requirements traceability (MR39)

| File | Contents |
| --- | --- |
| `requirements-traceability.csv` | Every requirement since MR36 and the MR39 brief, with status and evidence |
| `evidence/controls.csv` | Every control on a screen that can be opened: file, line, what it does, the requests it can send |
| `evidence/routes.csv` | Every production route: release state, whether a screen uses it, its database functions |
| `evidence/functions.csv` | Every production database function and how a user reaches it |

## Requirements

| Status | Requirements |
| --- | --- |
| Verified | 132 |
| Blocked approval | 25 |
| Partially implemented | 21 |
| Blocked external | 14 |
| Not started | 4 |
| Implemented unverified | 2 |

Every line that is not verified names what is missing.

## Controls to functions

| Item | Count |
| --- | --- |
| Controls | 1,602 |
| change something on the screen only | 1,074 |
| send a request | 439 |
| open another page | 79 |
| form fields and switched-off buttons | 10 |
| **do nothing** | **0** |

Of 284 production functions, 265 are reached by a control. 11 have a route but no screen, and 8 have neither: background jobs, and the contact form that production does not store.

## Limits

- The trace reads the code. It proves what is connected, not that it works; the browser, HTTP and database suites do that.
- Four addresses are put together while the program runs, so the tool cannot match them with the route list. They were checked by hand.
