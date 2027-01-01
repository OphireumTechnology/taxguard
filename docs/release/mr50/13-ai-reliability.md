# 13. Reliability of the agents

| What goes wrong | What happens |
| --- | --- |
| The server stops in the middle | Nothing half is kept. The same request can continue after five minutes (D143) |
| The answer is lost and the person clicks again | One result |
| Many people start the same thing at once | One result |
| The audit entry cannot be written | No result and no decision is kept |
| The emergency stop is pressed, or the assignment ends, while the agent works | No result is kept (D156) |
| The database is silent or lost | A limit ends the wait; the server goes on |
| Somebody changes a stored result or decision | The database refuses (D144) |

Tested on a real PostgreSQL database. No AI model is connected, so its failures were not tested.
