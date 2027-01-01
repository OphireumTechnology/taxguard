# 17. Is a document still the uploaded one?

| Word | Meaning |
| --- | --- |
| Recorded checksum | Calculated from the bytes at the upload |
| Compared bytes | The stored file was read again and compared |
| Seal | The list of a case file with its recorded checksums. It does not read the files |
| Backup, restored data | Separate; rehearsed with synthetic data only (report 28) |

| Case | Result |
| --- | --- |
| Changed, shortened, longer or empty file | Refused and recorded |
| Missing file | Refused, without a false alarm |
| Missing or invalid recorded checksum | Refused |
| The file changes while it is being delivered | The person gets the compared bytes; the next request is refused |
| Eight downloads at once | Eight times the same right file |
| Other client, other practice, staff without the case | Refused. They cannot tell whether the document exists |
| Access ends while the file is being read | Nothing is delivered |
| Session ended | Refused, and the page signs the person out |
| Store does not answer, or the audit entry fails | Nothing is delivered |
| Large case, compared in parts, also by two people | Ends; each file once |

No content of a document and no link to the store is written to a log.

## The whole way of one document

`documentToReturn.db.test.ts` follows one file on a real database: upload, quarantine, checksum, class, text recognition, agents, review, accepted value, calculation, conclusion, form line, draft.

| Misuse | Answer |
| --- | --- |
| Another practice, an outsider, a withdrawn assignment | Refused |
| Five uploads at once | One document |
| The stored file was changed | No download, no evidence |
| The checksum is missing or damaged | No evidence for a tax figure (D157) or an adjustment (D161) |
| A newer file arrived | The older value and the draft can no longer be used |
| Rules or files of another year | Refused |

The virus check and the text recognition were stand-ins, and the tax rules were invented.
