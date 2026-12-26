# 7. Concurrency coverage report

Each request that writes is sent twice, the second one while the first has written but not yet saved. 2,951 pairs were measured; in 2,715 the second request really waited for the first.

**Result for all 284 functions:** 141 safe, 31 counted again, 111 reads only, 1 not called. **Unverified: None.**

"Counted again" means that both requests count, as two separate requests would, for example two notes.

## The 24 functions without evidence in MR42

22 of them had no evidence and no reason; the others were covered elsewhere. Details, signatures and callers: `concurrency-functions.csv`.

| Function | Scenario | Raced | Result | Record | Authorization |
| --- | --- | --- | --- | --- | --- |
| `taxguard_apt_room` | Two people open the room of an appointment | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_apt_room_event` | The same room event is reported twice | 2 | safe | audit log | unauthorized access denied |
| `taxguard_b2t_categories_list` | Read | 0 | reads only | reads only | passed with listed exceptions |
| `taxguard_b2t_set_mapping` | The same account gets a category twice | 12 | counted again | audit log | unauthorized access denied |
| `taxguard_bill_ar_aging` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_client_notification_mark_read` | A notice is marked as read twice | 3 | safe | no record with reason | unauthorized access denied |
| `taxguard_client_notifications_list` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_comm_mark_read` | A conversation is marked as read twice | 2 | counted again | no record with reason | unauthorized access denied |
| `taxguard_comm_set_status` | A conversation is closed twice | 1 | safe | audit log | unauthorized access denied |
| `taxguard_comm_staff_inbox` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_create_session` | One sign-in creates its session twice | 6 | safe | audit log | passed with listed exceptions |
| `taxguard_ledger_work_queue` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_mfa_recovery_history` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_notification_pref_set` | The same preference is saved twice | 2 | safe | audit log | unauthorized access denied |
| `taxguard_notification_prefs` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_portal_consultations` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_rar_create` | A client asks for another advisor twice | 1 | safe | audit log | unauthorized access denied |
| `taxguard_rar_list_client` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_rar_queue` | Read | 0 | reads only | reads only | unauthorized access denied |
| `taxguard_rar_review` | Two managers decide the same request | 1 | safe | audit log | unauthorized access denied |
| `taxguard_rate_limit_hit` | 60 requests from two servers at once | 0 | not called | not measured | not applicable with justification |
| `taxguard_tax_rule_coverage_get` | Read | 0 | reads only | reads only | passed with listed exceptions |
| `taxguard_tax_rule_set_list` | Read | 0 | reads only | reads only | passed with listed exceptions |
| `taxguard_tax_rule_test_remove` | The same test is removed twice | 1 | safe | audit log | passed with listed exceptions |

`taxguard_rate_limit_hit` is tested on its own: 60 requests from two servers at once, and exactly the limit is let through.

The evidence of the browser suites is collected in the same folder and is part of this result.

For 21 of the 172 writing functions the second request never had to wait: 13 add independent rows, such as notes, 6 are refused at once and asked to try again, and 2 find nothing left to do.

**Limit:** two equal requests at once were tested for every writing function except the one named above. Two *different* functions at once were tested only for the important cases, such as approval, billing, ledger and stages.
