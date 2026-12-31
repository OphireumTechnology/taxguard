# 20. Way back for migrations

| Question | Answer |
| --- | --- |
| Migrations | 156 |
| With a tested way back | 143 |
| Without one: restore a backup | 13 |
| Tested | All forwards, back and forwards again on local, disposable databases |

A way back refuses to delete real rows. For work papers it stops as soon as one exists. Export them first.

The steps for the owner are in `docs/production/MIGRATION-INSTRUCTIONS.md`; its numbers are now 156 and 143.
