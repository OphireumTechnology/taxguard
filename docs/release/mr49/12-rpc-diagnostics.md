# 12. Functions of the database

| Check | Result |
| --- | --- |
| Every function that the program calls is tested | Passed |
| Browser roles run no function with raised rights | Passed |
| Forbidden requests | 19,208, 0 answered wrongly |
| Each writing function sent twice at once | 159 safe, 25 counted again, 120 reads only, 1 not called |
| Functions without evidence | none |

New in MR49: 6 functions of the diagnostics and one that compares a document. Only the server may call them.
