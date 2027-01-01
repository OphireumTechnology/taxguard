# The way back

| Situation | Way back |
| --- | --- |
| The new program has a fault | Deploy the commit before |
| A migration has a fault | 146 of 159 have a tested way back in `docs/proposed-migrations/rollback/`. For the others restore the backup |
| The two new proposals | Both have a way back: first 20270101100000, then 20270101090000. **It deletes the profile requests and the document links.** Make a backup first |
| An agent behaves wrongly | Emergency stop in the governance page |
| Data was written wrongly | Keep the data, stop writing, restore into a second database and compare |

Tested locally: every way back, an interruption at each step, backup and restore with comparison. Never tested on a hosted system.

To leave 60.0 as a whole: go back to `57c47044`. Nothing hosted depends on 60.0.
