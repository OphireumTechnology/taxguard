import { Router, type RequestHandler } from 'express';
import { createSafeRouter } from '../middleware/routeSafety';
import type { DbClient } from '../db/postgres';
import { assertClientAccess, requireAuth } from '../middleware/authMiddleware';
import { appendAuditLog } from '../audit/auditService';
import { newId, sanitizeText, sha256Hex } from '../security/authSecurity';
import { generateRequirementsFromQuestionnaire } from '../taxguard/questionnaireRequirements';

const requestProjection = `SELECT request_id AS id, request_id AS "requestId", client_id AS "clientId",
  tenant_id AS "tenantId", engagement_id AS "engagementId", tax_year AS "taxYear", title,
  instructions AS message, status, due_date AS "dueDate", category AS "requestType",
  client_response AS "clientResponse", row_version AS "rowVersion", created_at::text AS "createdAt"
  FROM taxguard_document_requests WHERE tenant_id=$1 AND client_id=$2 AND tax_year=$3 AND engagement_id=$4`;

function validAnswers(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const answers = value as Record<string, unknown>;
  if (!['single','married_filing_jointly','married_filing_separately','head_of_household','qualifying_surviving_spouse'].includes(String(answers.filingStatus)) ||
      typeof answers.stateOfResidency !== 'string' || !/^[A-Z]{2}$/.test(answers.stateOfResidency)) return false;
  return Object.entries(answers).every(([key, item]) => {
    if (key === 'filingStatus' || key === 'stateOfResidency') return typeof item === 'string';
    if (key === 'dependentCount') return Number.isSafeInteger(item) && Number(item) >= 0;
    if (key === 'additionalStates') return Array.isArray(item) && item.length <= 60 && item.every(x => typeof x === 'string' && /^[A-Z]{2}$/.test(x));
    if (key === 'materialTaxEventsDescription') return typeof item === 'string' && item.length <= 2000;
    return /^has[A-Z][a-zA-Z0-9]*$/.test(key) && typeof item === 'boolean';
  });
}

export function collectionRouter(db: DbClient) {
  const router = createSafeRouter();
  router.use(requireAuth(db));
  const scoped: RequestHandler = async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const actor = req.postgresAuth!;
      const writing = req.method === 'POST';
      const input = (writing ? req.body : req.query) ?? {};
      const clientId = input.clientId ?? actor.clientId;
      const year = Number(req.params.taxYear);
      if (!Number.isInteger(year) || year < 2015 || year > 2040 || typeof clientId !== 'string' || !clientId) {
        return res.status(400).json({ code: 'INVALID_COLLECTION_SCOPE' });
      }
      if (!(await assertClientAccess(db, req, res, clientId))) return;
      const { tenantId, identityId, role } = actor;
      const result = await db.withTransaction(async tx => {
        const row = (await tx.query(
          `SELECT w.*, d.status AS onboarding_status, c.identity_id AS owner_uid FROM taxguard_workflow_cases w
           JOIN taxguard_clients c USING (tenant_id,client_id)
           LEFT JOIN taxguard_onboarding_dossiers d USING (tenant_id,client_id)
           WHERE w.tenant_id=$1 AND w.client_id=$2 AND w.tax_year=$3 FOR UPDATE OF w`,
          [tenantId, clientId, year])).rows[0];
        if (!row || (input.engagementId !== undefined && input.engagementId !== row.engagement_id)) {
          return { status: 404, body: { code: 'CASE_NOT_FOUND' } };
        }
        const client = role === 'client' && row.owner_uid === identityId;
        const assigned = (role === 'accountant' && row.preparer_uid === identityId) ||
          (['reviewer', 'senior_reviewer'].includes(role) && row.reviewer_uid === identityId);
        const manager = ['practice_manager','admin','super_admin'].includes(role);
        const scope = { tenantId, clientId, taxYear: year, engagementId: row.engagement_id };
        const args = [tenantId, clientId, year, row.engagement_id];
        const { resource, requestId, action } = req.params;
        const denied = { status: 403, body: { code: 'COLLECTION_ACCESS_DENIED' } };
        if (!client && !assigned && !manager) return denied;
        if (row.onboarding_status !== 'APPROVED' || row.active_stage < 2) {
          return { status: 403, body: { code: 'STAGE_01_NOT_APPROVED' } };
        }
        const answers = row.questionnaire_answers;
        const hasAnswers = Object.keys(answers).length > 0;
        const revision = hasAnswers ? row.questionnaire_version : 0;
        if (!writing) {
          if (resource === 'questionnaire' || resource === 'requirements') {
            const requirements = hasAnswers && validAnswers(answers)
              ? generateRequirementsFromQuestionnaire(tenantId, clientId, year, answers) : [];
            if (resource === 'requirements') return { status: 200, body: { ...scope, requirements } };
            return { status: 200, body: { ...scope, requirements, questionnaire: hasAnswers
              ? { ...scope, answers, version: revision, source: 'CLIENT_REPORTED', professionalReviewRequired: true }
              : null } };
          }
          if (requestId) {
            const item = (await tx.query(requestProjection + ' AND request_id=$5', [...args, requestId])).rows[0];
            return item ? { status: 200, body: item } : { status: 404, body: { code: 'REQUEST_NOT_FOUND' } };
          }
          const page = await tx.query(requestProjection + ' AND request_id > $5 ORDER BY request_id LIMIT 101',
            [...args, String(input.after ?? '')]);
          return { status: 200, body: { ...scope, requests: page.rows.slice(0, 100),
            nextCursor: page.rows.length > 100 ? page.rows[99].requestId : null } };
        }
        if (row.case_status !== 'ACTIVE' || ![2, 3].includes(row.active_stage)) return denied;
        if ((resource === 'questionnaire' || action === 'respond') ? !client : !(assigned || manager)) return denied;
        const key = req.header('Idempotency-Key');
        if ((!key && action !== 'resolve') || (key && key.length > 150)) return { status: 400, body: { code: 'INVALID_REQUEST_KEY' } };
        const keyScope = sha256Hex(JSON.stringify([tenantId, clientId, year, row.case_id, identityId, req.path]));
        const hash = sha256Hex(JSON.stringify(input));
        const conflict = { status: 409, body: { code: 'COLLECTION_REVISION_CONFLICT' } };
        if (key) {
          const prior = (await tx.query('SELECT response_body FROM taxguard_idempotency_keys WHERE idem_key=$1 AND scope=$2',
            [key, keyScope])).rows[0]?.response_body;
          if (prior) return prior.hash === hash ? { status: 200, body: prior.body } : conflict;
        }
        let event: string;
        let body: Record<string, unknown> = { success: true };
        if (resource === 'questionnaire') {
          if (input.revision !== revision) return conflict;
          if (!validAnswers(input.answers)) return { status: 400, body: { code: 'INVALID_QUESTIONNAIRE' } };
          await tx.query(`UPDATE taxguard_workflow_cases SET questionnaire_answers=$2::jsonb, questionnaire_version=$3,
            row_version=row_version+1, updated_at=NOW() WHERE case_id=$1`, [row.case_id, JSON.stringify(input.answers), revision + 1]);
          body.version = revision + 1;
          event = 'TAX_QUESTIONNAIRE_SAVED';
        } else if (!action) {
          const title = sanitizeText(input.title, 200);
          const message = sanitizeText(input.message, 1000);
          if (!title || !message || !['CLARIFICATION','AMENDMENT'].includes(input.requestType)) {
            return { status: 400, body: { code: 'INVALID_REQUEST' } };
          }
          body.requestId = newId('creq');
          await tx.query(`INSERT INTO taxguard_document_requests
            (tenant_id,client_id,tax_year,engagement_id,request_id,title,instructions,category)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [...args, body.requestId, title, message, input.requestType]);
          event = 'COLLECTION_REQUEST_CREATED';
        } else {
          const reply = action === 'respond';
          const message = reply ? sanitizeText(input.message, 2000) : null;
          if (!Number.isInteger(input.rowVersion) || (reply && !message)) return { status: 400, body: { code: 'INVALID_RESPONSE' } };
          const changed = await tx.query(`UPDATE taxguard_document_requests SET client_response=COALESCE($7,client_response),
            status=$8, row_version=row_version+1, updated_at=NOW()
            WHERE tenant_id=$1 AND client_id=$2 AND tax_year=$3 AND engagement_id=$4 AND request_id=$5 AND row_version=$6
            AND ${reply ? "status IN ('OPEN','REQUESTED')" : "status='SUBMITTED' AND category IN ('CLARIFICATION','AMENDMENT')"}
            RETURNING row_version`, [...args, requestId, input.rowVersion, message, reply ? 'SUBMITTED' : 'RESOLVED']);
          if (!changed.rows.length) return conflict;
          body = { success: true, requestId, rowVersion: changed.rows[0].row_version };
          event = reply ? 'COLLECTION_RESPONSE_SUBMITTED' : 'COLLECTION_RESPONSE_RESOLVED';
        }
        await appendAuditLog(tx, { tenantId, clientId, actorUid: identityId, actorRole: role,
          category: 'INTAKE', action: event, caseId: row.case_id, targetId: body.requestId as string | undefined });
        if (key) await tx.query(`INSERT INTO taxguard_idempotency_keys (idem_key,scope,response_status,response_body)
          VALUES ($1,$2,200,$3::jsonb)`, [key, keyScope, JSON.stringify({ hash, body })]);
        return { status: 200, body };
      });
      return res.status(result.status).json(result.body);
    } catch (error) { next(error); }
  };
  router.get('/:resource(questionnaire|requirements|requests)/:taxYear', scoped);
  router.get('/:resource(requests)/:taxYear/:requestId', scoped);
  router.post('/:resource(questionnaire|requests)/:taxYear', scoped);
  router.post('/:resource(requests)/:taxYear/:requestId/:action(respond|resolve)', scoped);
  return router;
}
