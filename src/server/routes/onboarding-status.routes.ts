/** Read-only production access to the canonical Stage 01 onboarding record.
 * Never manufactures workflow/engagement records or grants stage eligibility.
 * The database independently confirms active member, client owner and identity.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';

type ScopedRpc = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown; error: { code?: string; message?: string } | null
  }>;
};
export interface OnboardingStatusDeps {
  authenticate?: RequestHandler;
  client?: () => ScopedRpc;
}

export function createOnboardingStatusRouter(deps: OnboardingStatusDeps = {}) {
  const router = Router();
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  router.use(deps.authenticate ?? authenticateToken);
  router.get('/status', async (request: AuthenticatedRequest, res) => {
    const actor = request.user;
    if (!actor || actor.role !== 'client' || actor.status !== 'active' ||
        !actor.tenantId || !actor.clientId || !actor.id) {
      return res.status(403).json({ code: 'ONBOARDING_ACCESS_DENIED' });
    }
    // The server-side session scope is authoritative, not any browser parameter.
    if (process.env.NODE_ENV === 'production' &&
        (!process.env.TAXGUARD_TENANT_ID ||
         actor.tenantId !== process.env.TAXGUARD_TENANT_ID)) {
      return res.status(403).json({ code: 'ONBOARDING_ACCESS_DENIED' });
    }
    try {
      const client = deps.client?.() ?? getSupabaseAdmin() as unknown as ScopedRpc;
      const response = await client.rpc('taxguard_portal_onboarding_status', {
        p_tenant: actor.tenantId, p_client: actor.clientId, p_actor: actor.id,
      });
      if (response.error) {
        const code = response.error.code === 'P0001' ? response.error.message : '';
        if (code === 'ONBOARDING_ACCESS_DENIED') return res.status(403).json({ code });
        if (code === 'ONBOARDING_NOT_FOUND') return res.status(404).json({ code });
        return res.status(503).json({ code: 'ONBOARDING_STATUS_UNAVAILABLE' });
      }
      const value = response.data as Record<string, unknown> | null;
      if (!value || value.clientId !== actor.clientId ||
          !['DRAFT','SUBMITTED','CHANGES_REQUESTED','APPROVED'].includes(String(value.status)) ||
          !Number.isSafeInteger(value.revision) || Number(value.revision) < 1) {
        return res.status(503).json({ code: 'ONBOARDING_STATUS_UNAVAILABLE' });
      }
      // Explicit allow-list: never return unreviewed staff notes, TINs or identity metadata.
      return res.json({
        clientId: value.clientId, status: value.status, revision: value.revision,
        updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
      });
    } catch {
      return res.status(503).json({ code: 'ONBOARDING_STATUS_UNAVAILABLE' });
    }
  });
  return router;
}
