# 11. Database

| Check | On the complete local database |
| --- | --- |
| Row security on every table | Passed |
| Fixed search path in functions with raised rights | Passed |
| No broken index | Passed |
| A primary key for every table | Passed |
| Rules checked against old rows | **13 rules are not.** They hold for every new row. On an empty database nothing can break them; before they are checked on a hosted one, a person must look at the old rows |

A test breaks each of these on purpose. The diagnosis finds it and passes again after the repair.
