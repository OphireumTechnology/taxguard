# 22 — Performance Assessment

**Newly executed on this branch:** `npm run test:load` (**0 problems**):
```json
{
  "concurrentUsers1": {
    "users": 1,
    "seconds": 6,
    "perSecond": 35,
    "requests": 211,
    "p50Ms": 31,
    "p95Ms": 33,
    "p99Ms": 34,
    "maxMs": 39,
    "statuses": {
      "200": 211
    },
    "serverCpuPercent": 14,
    "rssMb": 404,
    "heapMb": 273,
    "connections": 2,
    "slowestRoutes": [
      {
        "route": "/api/practice/clients/:client",
        "p95Ms": 34
      },
      {
        "route": "/api/practice/summary",
        "p95Ms": 33
      },
      {
        "route": "/api/practice/my-work",
        "p95Ms": 33
      }
    ]
  },
  "concurrentUsers10": {
    "users": 10,
    "seconds": 6,
    "perSecond": 579,
    "requests": 3475,
    "p50Ms": 15,
    "p95Ms": 29,
    "p99Ms": 59,
    "maxMs": 215,
    "statuses": {
      "200": 3475
    },
    "serverCpuPercent": 117,
    "rssMb": 404,
    "heapMb": 212,
    "connections": 10,
    "slowestRoutes": [
      {
        "route": "/api/practice/clients/:client",
        "p95Ms": 32
      },
      {
        "route": "/api/practice/my-work",
        "p95Ms": 32
      },
      {
        "route": "/api/practice/clients",
        "p95Ms": 30
      }
    ]
  },
  "concurrentUsers50": {
    "users": 50,
    "seconds": 6,
    "perSecond": 770,
    "requests": 4656,
    "p50Ms": 62,
    "p95Ms": 90,
    "p99Ms": 132,
    "maxMs": 353,
    "statuses": {
      "200": 4656
    },
    "serverCpuPercent": 111,
    "rssMb": 512,
    "heapMb": 381,
    "connections": 20,
    "slowestRoutes": [
      {
        "route": "/api/practice/summary",
        "p95Ms": 93
      },
      {
        "route": "/api/cases",
        "p95Ms": 92
      },
      {
        "route": "/api/practice/notifications",
        "p95Ms": 92
      }
    ]
  },
  "concurrentUsers150": {
    "users": 150,
    "seconds": 6.2,
    "perSecond": 701,
    "requests": 4336,
    "p50Ms": 198,
    "p95Ms": 297,
    "p99Ms": 359,
    "maxMs": 385,
    "statuses": {
      "200": 4336
    },
    "serverCpuPercent": 113,
    "rssMb": 587,
    "heapMb": 292,
    "connections": 20,
    "slowestRoutes": [
      {
        "route": "/api/billing/clients/:client/invoices",
        "p95Ms": 299
      },
      {
        "route": "/api/practice/clients",
        "p95Ms": 298
      },
      {
        "route": "/api/practice/clients/:client",
        "p95Ms": 297
      }
    ]
  },
  "duplicateSubmissions": {
    "sent": 40,
    "created": 1,
    "distinctIds": 1,
    "ms": 144,
    "statuses": {
      "201": 40
    }
  },
  "largeUploads": {
    "files": 6,
    "megabytesEach": 24,
    "requests": 6,
    "p50Ms": 1589,
    "p95Ms": 1616,
    "p99Ms": 1616,
    "maxMs": 1616,
    "statuses": {
      "201": 6
    },
    "rssBeforeMb": 587,
    "rssAfterMb": 1106,
    "above25Mb": 413
  },
  "queue": {
    "jobs": 300,
    "statuses": {
      "201": 300
    },
    "enqueuePerSecond": 563,
    "workers": 8,
    "completed": 300,
    "distinct": 300,
    "completedPerSecond": 819
  },
  "connectionsExhausted": {
    "users": 30,
    "seconds": 5,
    "perSecond": 434,
    "requests": 2184,
    "p50Ms": 40,
    "p95Ms": 61,
    "p99Ms": 2040,
    "maxMs": 2060,
    "statuses": {
      "200": 2184
    },
    "serverCpuPercent": 77,
    "rssMb": 723,
    "heapMb": 140,
    "connections": 20,
    "slowestRoutes": [
      {
        "route": "/api/practice/clients/:client",
        "p95Ms": 62
      },
      {
        "route": "/api/practice/notifications",
        "p95Ms": 61
      },
      {
        "route": "/api/practice/clients",
        "p95Ms": 61
      }
    ],
    "result": {
      "held": 20
    }
  },
  "databaseInterruption": {
    "users": 20,
    "seconds": 6,
    "perSecond": 750,
    "requests": 4507,
    "p50Ms": 24,
    "p95Ms": 41,
    "p99Ms": 67,
    "maxMs": 426,
    "statuses": {
      "200": 4503,
      "503": 4
    },
    "serverCpuPercent": 110,
    "rssMb": 724,
    "heapMb": 184,
    "connections": 20,
    "slowestRoutes": [
      {
        "route": "/api/practice/clients/:client",
        "p95Ms": 45
      },
      {
        "route": "/api/practice/my-work",
        "p95Ms": 44
      },
      {
        "route": "/api/practice/summary",
        "p95Ms": 41
      }
    ],
    "result": {
      "cut": 19,
      "answersAgainAfterMs": 388,
      "lastFailureAfterMs": 0
    },
    "afterwards": {
      "requests": 1608,
      "statuses": {
        "200": 1608
      }
    }
  },
  "memory": {
    "rounds": 4,
    "requests": 18965,
    "heapAfterRoundMb": [
      117,
      119,
      114,
      114
    ],
    "growthMb": -3
  }
}
```
Note: loopback disposable PostgreSQL without fsync on AMD Ryzen 5 5600X / 16 GB RAM.
