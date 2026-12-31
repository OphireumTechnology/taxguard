# 27. Security

This is our own check, **not** an independent security test. That one is still missing (R6).

| Check | Result |
| --- | --- |
| Requests sent again as a wrong person | 21,136 to 319 functions; wrongly answered: 0 |
| Work papers | Closed for other staff, other clients, other practices, clients and direct database access |
| Secrets in files, website or new commits | None found |
| Known holes in used packages | Check passed |
| Open defects of ours, critical or high | None known |
| Exposed Google keys | **Open. See report 28** |

Each function: `22-AUTHORIZATION-MATRIX.csv`. Addresses of the server: `21-API-INVENTORY.csv`.

A search never proves that nothing is left.
