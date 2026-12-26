# 08 — Tenant & Client Isolation

- **URL tenant mismatch (`AG-D005`):** All `/case-authority/:tenantId/:clientId/:engagementId/cases/:taxYear/*` routes in `portalAndWorkflowRoutes.ts` now pass `req.params.tenantId` into `assertClientAccess(db, req, res, clientId, req.params.tenantId)`, rejecting cross-tenant URLs with `403 CROSS_TENANT_DENIED` and emitting a `CRITICAL` security event.
- **Staff assignment scoping (`AG-D001`, `AG-D002`):** Onboarding queues and AI decision lists now use `assignedClientFilter` + `scopeUid`. Unassigned accountants cannot enumerate other clients' onboarding status, legal names, duplicate flags, or AI decision metadata.
- **Dev rollover scoping (`AG-D008`):** `POST /api/operations/rollover` now resolves and validates `resolveRouteClientContext(req, res, 'annual_rollover', req.body?.clientId)`.
- **Storage RLS:** `20261004000000_taxguard_private_storage_client_scope.sql` enforces `RESTRICTIVE` SELECT/INSERT/UPDATE/DELETE policies so permissive policies cannot broaden `taxguard-vault` access.
- **SQL/RPC isolation:** Verified by `src/tests-db/` suites (`everyRpcIsolation.db.test.ts`, `functionAccessInventory.db.test.ts`, `functionPrivileges.db.test.ts`) and `npm run test:db:functions`.
- **Upload path sanitization (`AG-D005`):** Path separators and `..` segments are stripped from uploaded `fileName` prior to constructing `storage_key`.
