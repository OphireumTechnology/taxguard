# 22. Backup and way back

| Check | Result |
| --- | --- |
| Backup and restore with PostgreSQL's own tools | 198 tables and 9,328 rows, equal |
| Recovery from exported data | 198 tables and 7,219 rows, equal |
| Way back for migrations | 124 scripts: 62 verified schema only, 62 verified reversible |
| Way back that would delete data | Refused by the script |

## Missing before staging

- [ ] Backup of the hosted database, restored once as a test
- [ ] Recovery to a point in time: bought or knowingly left out
- [ ] Longest accepted loss of data and time. Proposal: 15 minutes and 4 hours. **The owner decides**
- [ ] A named person who decides about a way back
