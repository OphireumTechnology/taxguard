# What was combined

The branch starts at `23eb7e27` of 56.0. The commits of others keep their author. No pull request was merged, nothing was pushed to `main`, and nobody's branch was changed.

| Source | Taken over as |
| --- | --- |
| A10 claim `7b777d94` | `d77f1f73`, `2589b7b5` |
| A11 `0a5e0c72` | `9605c7ec`, `88880ad9` |
| A12 `22c01575` | `b73ceca2` |
| A13 `012073b1` | `447f5108` |
| A14 `7623d619` | `9f368331` |
| A15 `a8a3ca67` | `eeb54202` |
| A16 `510c327d` | `a24d458a` |
| A17 `6206fde6` | `20905b82` |
| A18 `a6ebf0a1` and A19 `db65372b` | `5d2581f1` |
| Antigravity 57.0 `52790a16`, 58.0 `8f7acb6a` | `7e9acc5b`, `c4b9a83f`, `99541082`, `e762a164`, `b34bc190` |

Not in this version, planned for the next one: A20 `2c3bea30` and A21 `d191fb78`. They were published after the tested commit was made.

Not taken: the independent audit `97e18b2b` (contained in another form), the older A10 stream `82d7b1b6`, and A12 to A26 of the A09 branch, because they carry tax amounts for 2026 that no CPA approved. The registers in `docs/release/master-dev-58/` are the count of Antigravity by its own rule; they differ from ours.

## Commits

| Commit | Author | Content |
| --- | --- | --- |
| `d77f1f73` | Ophireum Multimedia Production | fix(workforce): bind A10 claim receipt and refresh authority before evidence access |
| `2589b7b5` | Ophireum Multimedia Production | test(workforce): regress foreign claims and revocation before A10 evidence reads |
| `9605c7ec` | Ophireum Multimedia Production | fix(workforce): reauthorize A11 snapshot persistence and readback |
| `88880ad9` | Ophireum Multimedia Production | test(workforce): exercise A11 snapshot boundary revocation and stop gates |
| `b73ceca2` | Ophireum Multimedia Production | fix(workforce): classify signed bookkeeping movements and bind row evidence |
| `9e5c9cce` | ar-tax-services-portal | feat: durable tax planning for a case, with independent review (stage 8) |
| `ef0fcc80` | ar-tax-services-portal | feat: download stored ledger reports, and seal them with the case file (stage 7) |
| `807529aa` | ar-tax-services-portal | fix: client onboarding no longer claims a duplicate scan that never ran (D184) |
| `447f5108` | Ophireum Multimedia Production | feat(workforce): verify independent A13 statement and ledger roll-forwards |
| `7e9acc5b` | ar-tax-services-portal | fix(ui): keep audit Apply filters button enabled during loading |
| `c4b9a83f` | ar-tax-services-portal | feat(ui): adopt design system primitives and upgrade sub-12px type (57.0 batch 1) |
| `65abdaa2` | ar-tax-services-portal | chore: refresh the traceability inventory after the contributor commits |
| `99541082` | ar-tax-services-portal | feat(ui): add A13 roll-forward view, BrandedButton default type, queue UI adoption, and 97 text-xs upgrades |
| `9f368331` | Ophireum Multimedia Production | feat(workforce): block approval of A14 journal drafts without support |
| `9b876a78` | ar-tax-services-portal | fix: keep the client pages open while the tax year changes (D185, D186) |
| `e762a164` | ar-tax-services-portal | feat(ui): add A14 journal proposal and A15 equity roll-forward views; upgrade ledger workspace |
| `b34bc190` | ar-tax-services-portal | feat(ui): add A16 book-to-tax bridge view, A13-A16 adapter, and canonical acceptance registers |
| `eeb54202` | Ophireum Multimedia Production | feat(workforce): A15 compares opening and closing equity |
| `a24d458a` | Ophireum Multimedia Production | feat(workforce): block approval of an A16 bridge without documents |
| `20905b82` | Ophireum Multimedia Production | feat(workforce): A17 ties each source to a document and approves nothing |
| `8c8b94b6` | ar-tax-services-portal | test(mfa): a claim may skip a job that a refused report still holds (D187) |
| `79de1bcc` | ar-tax-services-portal | fix: let a bookkeeper download a stored report, and prove interruptions from the database (D190-D192) |
| `5d2581f1` | Ophireum Multimedia Production | feat(workforce): A18 and A19 tie each fact to a document and approve nothing |

## Outside services

The code for sign-in, storage, OCR, email, AI, payments and calendar is tested with stand-ins. Signing and filing have an interface only and are off. None is connected. The test plan for each service: `../mr50/`, and `16-PROVIDER-INTEGRATIONS.md` of 56.0.
