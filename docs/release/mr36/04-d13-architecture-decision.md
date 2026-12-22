# 4. D13: authoritative database (MR36)

**Status: proposed, not approved. Nothing irreversible was done.**

## Proposal

Make the Supabase schema the only production schema. Keep the local PostgreSQL application for development until its remaining concepts are ported, then retire it.

| | Local application | Supabase |
| --- | --- | --- |
| Tables | 53 | 196 |
| Row level security | 0 tables | all 196 |
| Business rules in the database | 5 functions, 0 triggers | 542 functions, 145 triggers |
| Production routing | refused | gated, per route |

The 30 shared table names all differ in structure, so copying either schema over the other would damage data.

## The 23 local-only tables

| Local table | Canonical table | Result | Note |
| --- | --- | --- | --- |
| `taxguard_ai_decisions` | `ai_workforce_decisions`, `ai_human_reviews` | EQUIVALENT | Human decisions on advisories; canonical rows bind the evidence fingerprint. |
| `taxguard_ai_executions` | `ai_runs`, `ai_workforce_advisories` | EQUIVALENT | Runs, token use and advisory output. |
| `taxguard_ai_kill_switches` | `ai_kill_switches` | EQUIVALENT | Same concept, more scopes. |
| `taxguard_ai_security_events` | `ai_security_events` | EQUIVALENT | Same concept, with case scope. |
| `taxguard_annual_rollovers` | `taxguard_repeat_cases`, `taxguard_renewal_records` | PARTIAL | The canonical tables link the two cases and hold carry-forward candidates. They have no approved carryover snapshot with checksum and executor. |
| `taxguard_billing_catalog` | `taxguard_service_catalog`, `taxguard_service_price_history` | EQUIVALENT | Canonical adds price history. |
| `taxguard_career_applications` | none | NO_CANONICAL_TABLE | Applicant data has no canonical table. Needs an owner decision on scope and retention before any table is designed. |
| `taxguard_checklist_templates` | `taxguard_docreq_templates` | EQUIVALENT | Versioned request templates. |
| `taxguard_coa_accounts` | `taxguard_ledger_accounts` | EQUIVALENT | The older taxguard_chart_of_accounts is not the target. |
| `taxguard_comm_messages` | `taxguard_communication_messages` | EQUIVALENT | Sender name is resolved from the identity, not stored. |
| `taxguard_comm_threads` | `taxguard_communication_threads`, `taxguard_comm_reads` | EQUIVALENT | Unread state is kept per reader. |
| `taxguard_document_requests` | `taxguard_doc_requests`, `taxguard_doc_request_links` | EQUIVALENT | Linked documents are separate rows. |
| `taxguard_evidence_extractions` | `taxguard_extracted_data` | EQUIVALENT | Decision columns are added by the document vault proposal. |
| `taxguard_idempotency_keys` | `taxguard_mutation_idempotency`, `taxguard_idempotency_records` | EQUIVALENT | Canonical records are tenant-scoped and fingerprint the request. |
| `taxguard_journal_lines` | `taxguard_ledger_lines` | EQUIVALENT | Amounts are integer cents in the canonical ledger. |
| `taxguard_professional_reviews` | `taxguard_reviews`, `taxguard_tax_return_qc_reviews`, `taxguard_tax_return_final_authorizations` | EQUIVALENT | Canonical splits stage review, quality control and final authorization. |
| `taxguard_renewals` | `taxguard_renewal_records` | PARTIAL | Canonical holds the checklist and carry-forward candidates. Client consent, independent approval and the fee quote have no columns. |
| `taxguard_reviewed_facts` | `taxguard_tax_conclusions`, `taxguard_tax_conclusion_links`, `taxguard_tax_records` | EQUIVALENT | Conclusions carry preparer, reviewer and evidence links. |
| `taxguard_staff_recovery_requests` | `taxguard_mfa_recovery_requests`, `taxguard_mfa_reset_jobs` | EQUIVALENT | Maker-checker is enforced in the canonical table. |
| `taxguard_sync_authorizations` | `taxguard_accounting_write_authorizations`, `taxguard_accounting_sync_states` | PARTIAL | Write authorization is stricter in the canonical table. Revocation needs confirming against the provider contract. |
| `taxguard_tax_calculations` | `taxguard_tax_calc_runs`, `taxguard_tax_calc_input_lineage` | EQUIVALENT | Runs bind the rule set and input hashes. |
| `taxguard_workflow_cases` | `taxguard_cases`, `taxguard_case_assignments`, `taxguard_stage_states`, `taxguard_collection_questionnaires` | EQUIVALENT | Assignments, stage states and questionnaires are separate tables. |
| `taxguard_workflow_stage_events` | `taxguard_case_stage_events` | EQUIVALENT | Same concept, with evidence. |

19 already have an equivalent and need no new table.

## Design contracts for the missing functions

These are proposals only. No migration file was written, because the brief allows that after approval. Each function checks tenant, role, assignment and tax year, locks its row, takes a version and an idempotency key, and writes an audit entry.

| Function | Rule | Stage |
| --- | --- | --- |
| `taxguard_filing_reserve` | One reservation per signed, sealed return; the reviewer is not the preparer | 12 |
| `taxguard_filing_record_submission` | Provider reference once; an unknown outcome is never sent again | 12 |
| `taxguard_filing_acknowledge` | Only from a verified callback; a conflicting second answer is refused | 13 |
| `taxguard_notice_open`, `taxguard_notice_resolve` | Needs a new table; evidence required to resolve | 14 |
| `taxguard_monitoring_assign`, `taxguard_monitoring_resolve` | One owner per item | 15 |
| `taxguard_renewal_consent`, `taxguard_renewal_approve` | The client consents, another person approves | 17 |
| `taxguard_rollover_create` | New case at stage 1; carry-over snapshot with checksum | 18 |

## Reversibility

Each port would be additive: new tables and functions, with a rollback that drops only what it added. Rollback stays safe until real data is written; after that it needs a backup and the owner.

## Decision needed

1. Is Supabase authoritative?
2. Do job applications (`taxguard_career_applications`) belong in this product, and how long are they kept?
