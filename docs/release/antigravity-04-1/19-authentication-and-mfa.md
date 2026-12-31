# 19 — Authentication and MFA

`test:identity`: 5/5 files, 34/34 passed. `AG-D004`/`AG-D012` enforce `MAX_PASSWORD_LENGTH = 1024` pre-hash across all 6 auth routes + PBKDF2/scrypt helpers. `AG-D014` centralized `passwordPolicy.ts` prepared pending owner approval. Invalid session expiry fails closed (`AG-D009`).
