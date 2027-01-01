# 22. Release decisions

| Area | Decision |
| --- | --- |
| Development | **GO**: continue, review pull request 125 |
| Staging | **NO-GO** |
| Production | **NO-GO** |

| Condition | Development | Staging | Production |
| --- | --- | --- | --- |
| All checks on one version | Yes | Yes | Yes |
| Hosted checks | See report 2 | See report 2 | See report 2 |
| No open critical defect in our code | Yes | Yes | Yes |
| **Exposed keys revoked** | - | **No** | **No** |
| **D13 decided** | - | **No** | **No** |
| **Database changes approved** | - | **No** | **No** |
| **Staging approved and paid** | - | **No** | **No** |
| **Staging accepted** | - | - | **No** |
| **CPA review** | - | - | **No** |
| **Outside security review and test** | - | - | **No** |
| **Providers connected** | - | - | **No** |
| **Policies for storage and consent** | - | - | **No** |
| **Written permission of the owner** | - | **No** | **No** |

Good test results do not change these decisions.
