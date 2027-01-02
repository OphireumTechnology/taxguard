import type { Express, RequestHandler } from 'express';
import { verifySchemaReadiness, type ReadinessRpcClient, type SchemaReadiness, type SchemaRequirement } from './schemaReadiness';

/**
 * Production cutover gate for the durable routers that today run only on the development server.
 *
 * A router is reachable in production only when ALL of these hold, and otherwise is not mounted at all (the
 * production /api boundary answers 404):
 *   1. it is requested explicitly in TAXGUARD_PRODUCTION_ROUTE_CUTOVER (comma-separated keys);
 *   2. every proposal it depends on is listed in OWNER_APPROVED_PROPOSALS, which only an owner-approved,
 *      reviewed change may extend (empty: no review-only proposal is approved);
 *   3. the read-only schema probe (proposal 20261205130000) confirms every sentinel RPC exists and is executable by
 *      the service role only, and that every proposal version is recorded in the migration history; until verified
 *      the route answers 503 ROUTE_CUTOVER_SCHEMA_UNVERIFIED and never reaches the router.
 * Each router keeps its own store gate (practiceStoreConfigured), which is still closed in production: opening it
 * for the protected project is a separate owner decision at cutover time. Fails closed at every step.
 */
export const OWNER_APPROVED_PROPOSALS: readonly string[] = Object.freeze([]);

export interface CutoverRoute {
  key: string;
  path: string;
  /** Review-only proposals (version prefixes) whose functions the router calls. */
  proposals: readonly string[];
  /** RPCs that must exist before any request is passed on. */
  sentinelRpcs: readonly string[];
}

export const ROUTE_CUTOVER_CATALOG: readonly CutoverRoute[] = Object.freeze([
  { key: 'practice', path: '/api/practice', proposals: ['20261012250000', '20261012260000', '20261012320000', '20261018070000', '20261018090000', '20261018100000', '20261019230000', '20261019250000', '20261019260000', '20261019270000', '20261019280000', '20261019290000', '20261226090000', '20270101160000'], sentinelRpcs: ['taxguard_practice_client_detail', 'taxguard_dash_my_work'] },
  { key: 'stage-one', path: '/api/stage-one', proposals: ['20261012250000', '20261018030000', '20261019090000', '20270101090000'], sentinelRpcs: ['taxguard_onb_get', 'taxguard_profile_change_queue'] },
  { key: 'cases', path: '/api/cases', proposals: ['20261012250000', '20261012260000', '20261018030000', '20261018060000', '20261018090000', '20261018105000', '20261018180000', '20261019230000', '20261226090000', '20261226110000', '20261226120000', '20261226150000', '20261227115000', '20270101120000'], sentinelRpcs: ['taxguard_case_detail', 'taxguard_case_restaff', 'taxguard_case_exception_list', 'taxguard_notice_list', 'taxguard_renewal_get', 'taxguard_case_file_check', 'taxguard_case_file_bytes_state'] },
  { key: 'vault', path: '/api/vault', proposals: ['20261012250000', '20261012270000', '20261012310000', '20261014500000', '20261015030851', '20261015050000', '20261016040000', '20261018060000', '20261018080000', '20261018180000', '20261226170000', '20261227090000', '20270101160000'], sentinelRpcs: ['taxguard_doc_list', 'taxguard_doc_confirm_bytes'] },
  { key: 'billing', path: '/api/billing', proposals: ['20261012250000', '20261012270000', '20261012280000', '20261014470000', '20261015010000', '20261015070000', '20261018040000', '20261019000000', '20261019020000', '20261019030000', '20261019050000', '20261019060000', '20261224100000'], sentinelRpcs: ['taxguard_bill_list'] },
  // Staff identity: invitations, activation, sessions and MFA recovery. Invitation and recovery steps authenticate with the identity provider.
  // Before approving it, the owner also decides who may invite administrators (policy HC7) and reviews hosted identity on staging.
  { key: 'staff-access', path: '/api/staff-access', proposals: ['20261012020000', '20261012050000', '20261012060000', '20261012100000', '20261012110000', '20261012230000', '20261012340000', '20261012350000', '20261012370000', '20261016020000', '20261017000000'],
    sentinelRpcs: ['taxguard_create_staff_invitation_proven', 'taxguard_accept_staff_invitation', 'taxguard_approve_staff_activation_proven', 'taxguard_change_staff_membership_status_proven', 'taxguard_complete_mfa_recovery'] },
  { key: 'super-admin', path: '/api/super-admin', proposals: ['20261012230000', '20261224110000'], sentinelRpcs: ['taxguard_super_admin_record_view'] },
  // Signed provider events. Unauthenticated by design: the signature over the exact bytes is the authority.
  { key: 'payment-events', path: '/webhooks/payments/stripe', proposals: ['20261012280000', '20261015070000', '20261019020000', '20261224100000'], sentinelRpcs: ['taxguard_pay_apply_event', 'taxguard_pay_reconciliation'] },
  { key: 'book-to-tax', path: '/api/book-to-tax', proposals: ['20261012240000', '20261012250000', '20261012290000', '20261018070000', '20261019080000', '20261225100000', '20261226140000', '20261227150000'], sentinelRpcs: ['taxguard_b2t_overview'] },
  { key: 'tax-engine', path: '/api/tax-engine', proposals: ['20261012250000', '20261012260000', '20261012330000', '20261012340000', '20261012360000', '20261012380000', '20261018090000', '20261018150000', '20261018160000', '20261018170000', '20261018190000', '20261019100000', '20261019110000', '20261019115000', '20261019120000', '20261019130000', '20261019140000', '20261019150000', '20261019160000', '20261019170000', '20261019180000', '20261019190000', '20261019200000', '20261019210000', '20261019220000', '20261223120000', '20261224140000', '20261226100000', '20261226140000', '20261226150000', '20261227130000', '20261227140000', '20261228090000', '20261231090000', '20270101120000'],
    sentinelRpcs: ['taxguard_tax_run_list', 'taxguard_tax_research_list', 'taxguard_case_diagnostics_list', 'taxguard_case_risk_list', 'taxguard_tax_run_lineage', 'taxguard_tax_conclusion_list', 'taxguard_tax_form_mapping_list', 'taxguard_tax_return_list', 'taxguard_tax_return_verification_list', 'taxguard_tax_return_risk_list', 'taxguard_tax_return_final_readiness', 'taxguard_tax_return_final_list', 'taxguard_tax_return_signature_list', 'taxguard_tax_return_comparison', 'taxguard_tax_return_review_queue', 'taxguard_external_return_status', 'taxguard_external_signature_record', 'taxguard_external_signature_review', 'taxguard_external_filing_prepare', 'taxguard_tax_case_evidence', 'taxguard_case_workpaper_list', 'taxguard_case_review_queue', 'taxguard_case_plan_list'] },
  { key: 'communications', path: '/api/communications', proposals: ['20261012250000', '20261012270000', '20261013390000'], sentinelRpcs: ['taxguard_comm_threads'] },
  { key: 'scheduling', path: '/api/scheduling', proposals: ['20261012250000', '20261012270000', '20261014400000', '20261016030000', '20270101160000'], sentinelRpcs: ['taxguard_apt_list_client'] },
  { key: 'legal-matters', path: '/api/legal-matters', proposals: ['20261012250000', '20261012270000', '20261014420000', '20261014440000', '20270101160000'], sentinelRpcs: ['taxguard_legal_list'] },
  { key: 'audit-center', path: '/api/audit-center', proposals: ['20261014410000', '20261014460000', '20261014480000'], sentinelRpcs: ['taxguard_audit_center_list'] },
  { key: 'consultations', path: '/api/consultations', proposals: ['20261012250000', '20261012270000', '20261014400000', '20261014430000', '20270101160000'], sentinelRpcs: ['taxguard_consult_list'] },
  { key: 'client-portal', path: '/api/client-portal', proposals: ['20261012250000', '20261012260000', '20261012270000', '20261014440000', '20261016010000', '20261018030000', '20261018060000', '20261019230000'], sentinelRpcs: ['taxguard_portal_engagements'] },
  { key: 'client-signatures', path: '/api/client-signatures', proposals: ['20261012250000', '20261012270000', '20261018060000', '20261018190000', '20261019100000', '20261019110000', '20261019120000', '20261019150000', '20261019170000', '20261019180000', '20261019190000', '20261019231000'], sentinelRpcs: ['taxguard_portal_signature_packages'] },
  { key: 'reassignment', path: '/api/reassignment', proposals: ['20261012250000', '20261012270000', '20261014450000', '20270101160000'], sentinelRpcs: ['taxguard_rar_queue'] },
  { key: 'jobs', path: '/api/jobs', proposals: ['20261012250000', '20261018100000', '20261019240000'], sentinelRpcs: ['taxguard_job_list'] },
  { key: 'diagnostics', path: '/api/diagnostics', proposals: ['20261012230000', '20261012250000', '20261012260000', '20261226110000', '20261226160000', '20261227115000', '20261227120000'], sentinelRpcs: ['taxguard_diagnostic_overview', 'taxguard_diagnostic_collect', 'taxguard_diagnostic_collect_records'] },
  // Block 101: the public consultation form. Unauthenticated; the router keeps its own 8 KB body limit and rate limit.
  { key: 'public-consultations', path: '/api/public/consultation-requests', proposals: ['20261012250000', '20261012270000', '20261014400000', '20261014430000'], sentinelRpcs: ['taxguard_consult_submit'] },
  // MD61: durable Stage 14 resolution cases (separate from 20270101120000 case open points).
  { key: 'case-resolutions', path: '/api/case-resolutions', proposals: ['20261012260000', '20261018090000', '20270101130000'],
    sentinelRpcs: ['taxguard_case_resolution_list', 'taxguard_case_resolution_create', 'taxguard_case_resolution_get', 'taxguard_case_resolution_resolve'] },
  // MD61: durable Stage 15 case monitoring items.
  { key: 'case-monitoring', path: '/api/case-monitoring', proposals: ['20261012260000', '20261018090000', '20270101140000'],
    sentinelRpcs: ['taxguard_case_monitoring_list', 'taxguard_case_monitoring_create', 'taxguard_case_monitoring_update_status'] },
  // MD61: durable client/staff operations requests (separate from document-vault upload requests).
  { key: 'operations-requests', path: '/api/operations-requests', proposals: ['20261012250000', '20270101150000'],
    sentinelRpcs: ['taxguard_ops_request_list', 'taxguard_ops_request_create', 'taxguard_ops_request_respond', 'taxguard_ops_request_resolve'] },
]);

export type CutoverRefusal = 'NOT_REQUESTED' | 'UNKNOWN_ROUTE' | 'PROPOSAL_NOT_APPROVED';
export interface CutoverPlan {
  eligible: CutoverRoute[];
  refused: Array<{ key: string; reason: CutoverRefusal; missingProposals?: string[] }>;
}

/** Pure decision: which catalogued routes may be offered for schema verification. */
export function planCutover(requested: string | undefined, approved: readonly string[] = OWNER_APPROVED_PROPOSALS,
  catalog: readonly CutoverRoute[] = ROUTE_CUTOVER_CATALOG): CutoverPlan {
  const asked = new Set((requested ?? '').split(',').map(s => s.trim()).filter(Boolean));
  const known = new Set(catalog.map(r => r.key));
  const plan: CutoverPlan = { eligible: [], refused: [] };
  for (const key of asked) if (!known.has(key)) plan.refused.push({ key, reason: 'UNKNOWN_ROUTE' });
  for (const route of catalog) {
    if (!asked.has(route.key)) { plan.refused.push({ key: route.key, reason: 'NOT_REQUESTED' }); continue; }
    const missing = route.proposals.filter(p => !approved.includes(p));
    if (missing.length) plan.refused.push({ key: route.key, reason: 'PROPOSAL_NOT_APPROVED', missingProposals: missing });
    else plan.eligible.push(route);
  }
  return plan;
}

/** Verifies one route's database prerequisites (src/server/schemaReadiness.ts). */
export type RouteVerifier = (route: CutoverRoute) => Promise<SchemaReadiness>;
export interface CutoverStatus { key: string; path: string; state: 'NOT_CUT_OVER' | 'VERIFYING' | 'VERIFIED' | 'SCHEMA_UNVERIFIED'; reason?: string; missing?: string[] }

/** The database prerequisites of a route: its sentinel functions and every proposal version it depends on. */
export function routeSchemaRequirement(route: CutoverRoute): SchemaRequirement {
  return { functions: route.sentinelRpcs, migrations: route.proposals };
}

/** The production verifier: the read-only catalog probe over the service-role client, with a bounded timeout. */
export function databaseRouteVerifier(client: ReadinessRpcClient | null, timeoutMs?: number): RouteVerifier {
  return route => verifySchemaReadiness(client, routeSchemaRequirement(route), { timeoutMs });
}

/**
 * Mounts eligible routes behind a verification gate. Routes that are not eligible are not mounted at all.
 * Verification runs once per route; any state other than VERIFIED keeps the route at 503
 * ROUTE_CUTOVER_SCHEMA_UNVERIFIED, with the readiness state in the administrator status.
 */
export function mountCutoverRoutes(app: Express, plan: CutoverPlan, factories: Readonly<Record<string, () => RequestHandler>>, verifier: RouteVerifier | null) {
  const status = new Map<string, CutoverStatus>();
  for (const r of plan.refused) {
    const route = ROUTE_CUTOVER_CATALOG.find(c => c.key === r.key);
    if (route) status.set(r.key, { key: r.key, path: route.path, state: 'NOT_CUT_OVER',
      reason: r.reason === 'PROPOSAL_NOT_APPROVED' ? 'OWNER_APPROVAL_MISSING' : r.reason, ...(r.missingProposals ? { missing: r.missingProposals } : {}) });
  }
  for (const route of plan.eligible) {
    const factory = factories[route.key];
    if (!factory) { status.set(route.key, { key: route.key, path: route.path, state: 'SCHEMA_UNVERIFIED', reason: 'ROUTER_UNAVAILABLE' }); continue; }
    status.set(route.key, { key: route.key, path: route.path, state: 'VERIFYING' });
    const readiness: Promise<SchemaReadiness> = verifier
      ? verifier(route).catch((): SchemaReadiness => ({ state: 'DATABASE_UNAVAILABLE' }))
      : Promise.resolve({ state: 'MISSING_CONFIGURATION' });
    const verified = readiness.then(r => {
      status.set(route.key, { key: route.key, path: route.path, state: r.state === 'VERIFIED' ? 'VERIFIED' : 'SCHEMA_UNVERIFIED',
        ...(r.state === 'VERIFIED' ? {} : { reason: r.state, ...(r.missing ? { missing: r.missing } : {}) }) });
      return r.state === 'VERIFIED';
    });
    const router = factory();
    app.use(route.path, (req, res, next) => {
      verified.then(ok => ok ? router(req, res, next) : res.status(503).json({ code: 'ROUTE_CUTOVER_SCHEMA_UNVERIFIED' }), () => res.status(503).json({ code: 'ROUTE_CUTOVER_SCHEMA_UNVERIFIED' }));
    });
  }
  return { status: () => [...status.values()].sort((a, b) => a.key.localeCompare(b.key)) };
}
