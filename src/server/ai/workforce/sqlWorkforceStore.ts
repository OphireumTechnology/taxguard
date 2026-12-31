import { isDeepStrictEqual } from 'node:util';
import { validA10Principal, validA10Rationale } from '../../../shared/a10ReviewHistory';
import { A09_STAGES } from '../../../shared/a09Review';
import { sameA10Instant, validA10DecisionTime } from '../../../shared/a10ReviewTime';
import { a10DecisionReceipt, validA10ReviewOptions } from './a10DuplicateWorkflow';
import { hasValidA10EvidenceBinding, isWorkforceStaffRole, a10ReviewConflict, workforceReviewerRoles } from './authority';
import type { AgentId } from '../../../ai/types';
import type { TransactionalSql } from '../governance/SqlGovernanceStore';
import {
  WorkforceError,
  type WorkforceAdvisoryOutput,
  type WorkforceHumanDecisionRecord,
  type WorkforceJobRecord,
  type WorkforceJobStatus,
  type WorkforceStore,
} from './contracts';

/**
 * Parameterized PostgreSQL transactional store for TaxGuard's 61-agent workforce.
 * Backed by migration 20261122120000_ai_workforce_jobs_and_decisions.sql:
 *   - ai_workforce_jobs
 *   - ai_workforce_advisories
 *   - ai_workforce_decisions
 *
 * Guarantees:
 * - Tenant-scoped queries on every read/write.
 * - Idempotent job creation via (tenant_id, agent_id, idempotency_key).
 * - Atomic row-locked concurrent-decision conflict prevention (`SELECT ... FOR UPDATE` +
 *   unique constraint on advisory_id).
 */
// Check persisted policy before mapping literal flags and again under the decision lock.
const a10ReadPolicy = `(agent_id <> 'A10' OR (
  output_audience = 'STAFF_REVIEWER' AND human_review_required IS TRUE
  AND authoritative_mutation IS FALSE AND external_submission_allowed IS FALSE
  AND length(btrim(requested_by)) > 0
))`;

export class SqlWorkforceStore implements WorkforceStore {
  constructor(private readonly db: TransactionalSql) {}

  async createOrGetJob(
    job: Omit<WorkforceJobRecord, 'created_at' | 'updated_at'>,
  ): Promise<{ job: WorkforceJobRecord; created: boolean }> {
    // A concurrent insert can abort PostgreSQL's serializable snapshot.
    // Retry this idempotent operation in a fresh transaction only for SQLSTATE 40001.
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.insertOrReadJob(job);
      } catch (error) {
        const serializationFailure = error instanceof Error && 'code' in error && error.code === '40001';
        if (!serializationFailure) throw error;
        if (attempt === 3) throw new WorkforceError('WORKFORCE_JOB_UNCONFIRMED', 503);
      }
    }
  }

  private insertOrReadJob(job: Omit<WorkforceJobRecord, 'created_at' | 'updated_at'>) {
    return this.db.transaction(async sql => {
      const inserted = (
        await sql.query<WorkforceJobRecord>(
          `INSERT INTO ai_workforce_jobs (
             job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id,
             agent_id, workflow_stage, requested_by, evidence_source_ids, metadata_payload,
             status, advisory_id, error_code
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15)
           ON CONFLICT (tenant_id, agent_id, idempotency_key) DO NOTHING
           RETURNING job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id,
                     agent_id, workflow_stage, requested_by, evidence_source_ids, metadata_payload,
                     status, advisory_id, error_code, created_at, updated_at`,
          [
            job.job_id,
            job.idempotency_key,
            job.tenant_id,
            job.client_id,
            job.tax_case_id,
            job.tax_year,
            job.case_record_id,
            job.agent_id,
            job.workflow_stage,
            job.requested_by,
            JSON.stringify(job.evidence_source_ids),
            JSON.stringify(job.metadata_payload),
            job.status,
            job.advisory_id,
            job.error_code,
          ],
        )
      ).rows[0];

      if (inserted) {
        return { job: inserted, created: true };
      }

      const existing = (
        await sql.query<WorkforceJobRecord>(
          `SELECT job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id,
                  agent_id, workflow_stage, requested_by, evidence_source_ids, metadata_payload,
                  status, advisory_id, error_code, created_at, updated_at
           FROM ai_workforce_jobs
           WHERE tenant_id = $1 AND agent_id = $2 AND idempotency_key = $3
           LIMIT 1`,
          [job.tenant_id, job.agent_id, job.idempotency_key],
        )
      ).rows[0];

      if (existing) {
        return { job: existing, created: false };
      }

      throw new WorkforceError('WORKFORCE_JOB_UNCONFIRMED', 503);
    });
  }

  async getJob(tenantId: string, jobId: string): Promise<WorkforceJobRecord | null> {
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<WorkforceJobRecord>(
          `SELECT job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id,
                  agent_id, workflow_stage, requested_by, evidence_source_ids, metadata_payload,
                  status, advisory_id, error_code, created_at, updated_at
           FROM ai_workforce_jobs
           WHERE tenant_id = $1 AND job_id = $2
           LIMIT 1`,
          [tenantId, jobId],
        )
      ).rows;
      return rows[0] ?? null;
    });
  }

  async updateJobStatus(
    tenantId: string,
    jobId: string,
    status: WorkforceJobStatus,
    patch?: { advisory_id?: string | null; error_code?: string | null; claim_id?: string },
  ): Promise<WorkforceJobRecord> {
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<WorkforceJobRecord>(
          `UPDATE ai_workforce_jobs
           SET status = $3,
               advisory_id = COALESCE($4, advisory_id),
               error_code = $5,
               metadata_payload = CASE
                 WHEN agent_id <> 'A10' THEN metadata_payload
                 WHEN $3 = 'PROCESSING' AND $6::uuid IS NOT NULL
                   THEN metadata_payload || jsonb_build_object('processing_claim', $6::uuid)
                 ELSE metadata_payload - 'processing_claim'
               END,
               updated_at = now()
           WHERE tenant_id = $1 AND job_id = $2
             AND ($3 <> 'PROCESSING' OR status NOT IN ('PROCESSING', 'COMPLETED', 'STALE'))
             AND status <> 'COMPLETED'
             AND (agent_id <> 'A10' OR $3 = 'PROCESSING' OR
                  ((metadata_payload->>'processing_claim') IS NOT DISTINCT FROM $6::uuid::text
                   AND ($6::uuid IS NULL OR status = 'PROCESSING')))
             AND (agent_id <> 'A10' OR $3 <> 'PROCESSING' OR status = 'QUEUED')
             AND (agent_id <> 'A10' OR $3 <> 'QUEUED' OR (status = 'PROCESSING' AND advisory_id IS NULL AND $4::uuid IS NULL))
           RETURNING job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id,
                     agent_id, workflow_stage, requested_by, evidence_source_ids, metadata_payload,
                     status, advisory_id, error_code, created_at, updated_at`,
          [tenantId, jobId, status, patch?.advisory_id ?? null, patch?.error_code ?? null, patch?.claim_id ?? null],
        )
      ).rows;
      if (!rows[0]) {
        if (status === 'PROCESSING' || patch?.claim_id) throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
        throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
      }
      return rows[0];
    });
  }

  /**
   * An execution takes seconds and every database answer has a limit. After five minutes its server has stopped, and
   * without this the same request would be refused forever. A late first worker cannot store a second result: storing
   * needs the job to be PROCESSING, and for A10 also the claim that is removed here.
   */
  async releaseAbandonedJob(tenantId: string, jobId: string): Promise<WorkforceJobRecord | null> {
    return this.db.transaction(async sql => (await sql.query<WorkforceJobRecord>(
      `UPDATE ai_workforce_jobs SET status = 'QUEUED', metadata_payload = metadata_payload - 'processing_claim', updated_at = now()
       WHERE tenant_id = $1 AND job_id = $2 AND status = 'PROCESSING' AND advisory_id IS NULL AND updated_at < now() - interval '5 minutes'
       RETURNING *`, [tenantId, jobId])).rows[0] ?? null);
  }

  async saveAdvisory(advisory: WorkforceAdvisoryOutput): Promise<WorkforceAdvisoryOutput> {
    return this.db.transaction(async sql => {
      await this.insertAdvisory(sql, advisory);
      return advisory;
    });
  }

  async completeJobWithAdvisory(advisory: WorkforceAdvisoryOutput, claimId?: string): Promise<WorkforceJobRecord> {
    return this.db.transaction(async sql => {
      await this.insertAdvisory(sql, advisory);
      const { rows } = await sql.query<WorkforceJobRecord>(
        `UPDATE ai_workforce_jobs
         SET status = 'COMPLETED', advisory_id = $3, error_code = NULL, metadata_payload = metadata_payload - 'processing_claim', updated_at = now()
         WHERE tenant_id = $1 AND job_id = $2 AND status = 'PROCESSING'
           AND agent_id = $4 AND client_id = $5 AND tax_case_id = $6 AND tax_year = $7
           AND workflow_stage = $8 AND requested_by = $9
           AND metadata_payload->>'evidence_fingerprint' = $10
           AND (agent_id <> 'A10' OR (metadata_payload->>'processing_claim') IS NOT DISTINCT FROM $11::uuid::text)
         RETURNING *`,
        [advisory.scope.tenant_id, advisory.job_id, advisory.advisory_id, advisory.agent_id,
          advisory.scope.client_id, advisory.scope.tax_case_id, advisory.scope.tax_year,
          advisory.workflow_stage, advisory.requested_by, advisory.evidence_fingerprint, claimId ?? null],
      );
      if (!rows[0]) throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
      if (advisory.agent_id === 'A10') {
        const selected = rows[0].evidence_source_ids;
        const pins = advisory.evidence_pins;
        if (!Array.isArray(selected) || selected.length !== pins.length || new Set(selected).size !== selected.length ||
            pins.some((pin, index) => pin.source_id !== selected[index])) {
          throw new WorkforceError('WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', 409);
        }
      }
      return rows[0];
    });
  }

  private async insertAdvisory(
    sql: Parameters<Parameters<TransactionalSql['transaction']>[0]>[0],
    advisory: WorkforceAdvisoryOutput,
  ): Promise<void> {
    if (advisory.agent_id === 'A10' && (
      advisory.workflow_stage !== 3 || !hasValidA10EvidenceBinding(advisory.evidence_pins, advisory.evidence_fingerprint)
    )) {
      throw new WorkforceError('WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', 409);
    }
    if (advisory.agent_id === 'A10' && (
      advisory.output_audience !== 'STAFF_REVIEWER' ||
      advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false ||
      typeof advisory.requested_by !== 'string' || !advisory.requested_by.trim() ||
      advisory.required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
      !validA10ReviewOptions(advisory.permitted_decisions)
    )) {
      throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
    }
    await sql.query(
      `INSERT INTO ai_workforce_advisories (
         advisory_id, job_id, tenant_id, client_id, tax_case_id, tax_year,
         agent_id, agent_name, batch_id, workflow_stage, status, summary,
         findings, structured_data, evidence_pins, evidence_fingerprint,
         authority_citations, required_reviewer_role, permitted_decisions,
         output_audience, human_review_required, authoritative_mutation,
         external_submission_allowed, requested_by, created_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
         $13::jsonb,$14::jsonb,$15::jsonb,$16,$17::jsonb,$18,$19::jsonb,
         $20,true,false,false,$21,$22
       )`,
      [
        advisory.advisory_id,
        advisory.job_id,
        advisory.scope.tenant_id,
        advisory.scope.client_id,
        advisory.scope.tax_case_id,
        advisory.scope.tax_year,
        advisory.agent_id,
        advisory.agent_name,
        advisory.batch_id,
        advisory.workflow_stage,
        advisory.status,
        advisory.summary,
        JSON.stringify(advisory.findings),
        JSON.stringify(advisory.structured_data),
        JSON.stringify(advisory.evidence_pins),
        advisory.evidence_fingerprint,
        JSON.stringify(advisory.authority_citations),
        advisory.required_reviewer_role,
        JSON.stringify(advisory.permitted_decisions),
        advisory.output_audience,
        advisory.requested_by,
        advisory.created_at,
      ],
    );
    await this.audit(sql, advisory.scope, 'AI_WORKFORCE_ADVISORY_RECORDED', advisory.requested_by, null, {
      advisoryId: advisory.advisory_id, agentId: advisory.agent_id, stage: advisory.workflow_stage, status: advisory.status,
    });
  }

  /** Part of the caller's transaction: a result or decision and its audit entry exist together or not at all. References only, no content. */
  private async audit(
    sql: Parameters<Parameters<TransactionalSql['transaction']>[0]>[0],
    scope: { tenant_id: string; client_id: string; tax_case_id: string; tax_year: number },
    action: string, actorUid: string, actorRole: string | null, references: Record<string, string | number>,
  ): Promise<void> {
    await sql.query(
      `INSERT INTO taxguard_audit_log (tenant_id, case_id, action, actor_uid, actor_role, metadata) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [scope.tenant_id, scope.tax_case_id, action, actorUid, actorRole,
        JSON.stringify({ clientId: scope.client_id, taxYear: scope.tax_year, ...references })],
    );
  }

  async getAdvisory(tenantId: string, advisoryId: string): Promise<WorkforceAdvisoryOutput | null> {
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<any>(
          `SELECT *, ${reviewTimestamp('created_at')} AS precise_created_at FROM ai_workforce_advisories WHERE tenant_id = $1 AND advisory_id = $2 AND ${a10ReadPolicy} LIMIT 1`,
          [tenantId, advisoryId],
        )
      ).rows;
      const row = rows[0];
      if (!row || row.tenant_id !== tenantId || row.advisory_id !== advisoryId) return null;
      return mapAdvisoryRow(row);
    });
  }

  async listCaseAdvisories(
    tenantId: string,
    taxCaseId: string,
    agentId?: AgentId,
  ): Promise<readonly WorkforceAdvisoryOutput[]> {
    return this.db.transaction(async sql => {
      const params: unknown[] = [tenantId, taxCaseId];
      const filter = agentId ? (params.push(agentId), ` AND agent_id = $3`) : '';
      const rows = (
        await sql.query<any>(
          `SELECT *, ${reviewTimestamp('created_at')} AS precise_created_at FROM ai_workforce_advisories
           WHERE tenant_id = $1 AND tax_case_id = $2${filter} AND ${a10ReadPolicy}
           ORDER BY created_at DESC, advisory_id DESC LIMIT 100`,
          params,
        )
      ).rows;
      if (rows.some(row => row.tenant_id !== tenantId || row.tax_case_id !== taxCaseId ||
          (agentId && row.agent_id !== agentId))) {
        throw new WorkforceError('WORKFORCE_ADVISORY_SCOPE_MISMATCH', 503);
      }
      return rows.map(mapAdvisoryRow);
    });
  }

  async listAgentAdvisories(tenantId: string, agentIds: readonly AgentId[], limit: number): Promise<readonly WorkforceAdvisoryOutput[]> {
    return this.db.transaction(async sql => {
      const { rows } = await sql.query<any>(
        `SELECT *, ${reviewTimestamp('created_at')} AS precise_created_at FROM ai_workforce_advisories
         WHERE tenant_id = $1 AND agent_id = ANY($2::text[]) AND ${a10ReadPolicy} ORDER BY created_at DESC, advisory_id DESC LIMIT $3`,
        [tenantId, [...agentIds], limit]);
      if (rows.some(row => row.tenant_id !== tenantId || !agentIds.includes(row.agent_id))) throw new WorkforceError('WORKFORCE_ADVISORY_SCOPE_MISMATCH', 503);
      return rows.map(mapAdvisoryRow);
    });
  }

  async recordDecisionAtomic(
    decision: WorkforceHumanDecisionRecord,
  ): Promise<WorkforceHumanDecisionRecord> {
    if (decision.agent_id === 'A10' &&
        !hasValidA10EvidenceBinding(decision.bound_evidence_versions, decision.bound_evidence_fingerprint)) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }

    // Bind every retry to the validated reviewer intent, including nested evidence.
    const submitted = decision.agent_id === 'A10' ? a10DecisionReceipt(decision)
      : (decision.agent_id === 'A09' || decision.agent_id === 'A34') ? structuredClone(decision) : decision;
    // A concurrent decision can invalidate the transaction snapshot at insert or commit.
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.insertDecision(submitted);
      } catch (error) {
        // PostgreSQL aborts the deadlock victim. Never replay an ambiguous transport failure.
        if (!(error instanceof Error) || error instanceof WorkforceError || !('code' in error) ||
            (error.code !== '40001' && !(['A09', 'A10', 'A34'].includes(submitted.agent_id) &&
              error.code === '40P01'))) throw error;
        if (attempt === 3) throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
      }
    }
  }

  private insertDecision(decision: WorkforceHumanDecisionRecord) {
    return this.db.transaction(async sql => {
      const advisoryRows = (
        await sql.query<{ advisory_created_at: string; evidence_fingerprint: string; pins_match: boolean; requested_by: string; decision_permitted: boolean; permitted_decisions: unknown; required_reviewer_role: string }>(
          `SELECT evidence_fingerprint, requested_by, permitted_decisions, required_reviewer_role, evidence_pins = $7::jsonb AS pins_match,
                  permitted_decisions @> jsonb_build_array($8::text) AS decision_permitted,
                  ${reviewTimestamp('created_at')} AS advisory_created_at
           FROM ai_workforce_advisories
           WHERE tenant_id = $1 AND advisory_id = $2
             AND client_id = $3 AND tax_case_id = $4 AND tax_year = $5 AND agent_id = $6
             AND ${a10ReadPolicy} AND (agent_id <> 'A10' OR workflow_stage = 3)
             AND (agent_id <> 'A09' OR (workflow_stage = ANY(ARRAY[${A09_STAGES.join(',')}]) AND required_reviewer_role = 'REVIEWER'))
             AND (agent_id <> 'A34' OR (workflow_stage IN (6,10,12,13,14) AND required_reviewer_role = 'REVIEWER'))
             AND (agent_id NOT IN ('A09', 'A10', 'A11', 'A34') OR (
               human_review_required IS TRUE
               AND authoritative_mutation IS FALSE
               AND external_submission_allowed IS FALSE
               AND jsonb_typeof(permitted_decisions) = 'array'
             ))
           FOR UPDATE`,
          [decision.tenant_id, decision.advisory_id, decision.client_id, decision.tax_case_id,
            decision.tax_year, decision.agent_id, JSON.stringify(decision.bound_evidence_versions), decision.decision],
        )
      ).rows;

      if (!advisoryRows[0]) {
        throw new WorkforceError('WORKFORCE_ADVISORY_NOT_FOUND', 404);
      }
      if (advisoryRows[0].evidence_fingerprint !== decision.bound_evidence_fingerprint ||
          (decision.agent_id === 'A10' ? advisoryRows[0].pins_match !== true : !advisoryRows[0].pins_match)) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      }

      if ((decision.agent_id === 'A09' || decision.agent_id === 'A34') && (advisoryRows.length !== 1 ||
          advisoryRows[0].required_reviewer_role !== 'REVIEWER' ||
          advisoryRows[0].decision_permitted !== true || advisoryRows[0].pins_match !== true ||
          decision.synthetic_staging_gate_used !== false || decision.authoritative_mutation !== false)) {
        throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
      }
      if (decision.agent_id === 'A09' || decision.agent_id === 'A34') {
        if (!validA10Rationale(decision.rationale)) {
          throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
        }
      }
      if (decision.agent_id === 'A09') {
        if (!workforceReviewerRoles.includes(decision.reviewer_role))
          throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
        if (!Array.isArray(advisoryRows[0].permitted_decisions) ||
            !advisoryRows[0].permitted_decisions.includes(decision.decision))
          throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
      }
      if (decision.agent_id === 'A34') {
        if (!['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(decision.reviewer_role))
          throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
        if (!['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'REJECT_PROPOSAL'].includes(decision.decision) ||
            !Array.isArray(advisoryRows[0].permitted_decisions) ||
            !advisoryRows[0].permitted_decisions.includes(decision.decision))
          throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
      }
      const maker = advisoryRows[0].requested_by;
      if (decision.agent_id === 'A09' || decision.agent_id === 'A10' || decision.agent_id === 'A34'
        ? !validA10Principal(maker) || !validA10Principal(decision.reviewer_uid) ||
          a10ReviewConflict(maker, decision.reviewer_uid)
        : maker === decision.reviewer_uid) {
        throw new WorkforceError('WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED', 403);
      }

      if (decision.agent_id === 'A10' && decision.synthetic_staging_gate_used !== true) {
        throw new WorkforceError('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL', 503);
      }
      // Recheck the locked row on every transaction attempt, including serialization retries.
      if ((decision.agent_id === 'A09' || decision.agent_id === 'A10' || decision.agent_id === 'A34') &&
          !validA10DecisionTime(advisoryRows[0].advisory_created_at, decision.recorded_at)) {
        throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
      }
      // The workflow checks assignment and the configured staging subset.
      // The store must never persist an unknown role or an unusable review rationale.
      if (decision.agent_id === 'A10') {
        if (!isWorkforceStaffRole(decision.reviewer_role)) {
          throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
        }
        if (!validA10Rationale(decision.rationale)) {
          throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
        }
      }
      if (!advisoryRows[0].decision_permitted ||
          (decision.agent_id === 'A10' && (
            advisoryRows[0].required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
            advisoryRows[0].decision_permitted !== true ||
            !validA10ReviewOptions(advisoryRows[0].permitted_decisions) ||
            !advisoryRows[0].permitted_decisions.includes(decision.decision)
          ))) {
        throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
      }

      const inserted = await sql.query<Omit<WorkforceHumanDecisionRecord, 'recorded_at'> & { recorded_at: string | Date }>(
        `INSERT INTO ai_workforce_decisions (
           decision_id, advisory_id, tenant_id, client_id, tax_case_id, tax_year,
           agent_id, bound_evidence_fingerprint, bound_evidence_versions,
           reviewer_uid, reviewer_role, decision, rationale,
           synthetic_staging_gate_used, authoritative_mutation, recorded_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,false,$15)
         ON CONFLICT (tenant_id, advisory_id) DO NOTHING
         RETURNING decision_id, advisory_id, tenant_id, client_id, tax_case_id, tax_year,
                   agent_id, bound_evidence_fingerprint, bound_evidence_versions,
                   reviewer_uid, reviewer_role, decision, rationale,
                   synthetic_staging_gate_used, authoritative_mutation, ${reviewTimestamp('recorded_at')} AS recorded_at`,
        [
          decision.decision_id,
          decision.advisory_id,
          decision.tenant_id,
          decision.client_id,
          decision.tax_case_id,
          decision.tax_year,
          decision.agent_id,
          decision.bound_evidence_fingerprint,
          JSON.stringify(decision.bound_evidence_versions),
          decision.reviewer_uid,
          decision.reviewer_role,
          decision.decision,
          decision.rationale,
          decision.synthetic_staging_gate_used,
          decision.recorded_at,
        ],
      );

      if (inserted.rows.length === 0) {
        throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
      }

      await this.audit(sql, decision, 'AI_WORKFORCE_DECISION_RECORDED', decision.reviewer_uid, decision.reviewer_role, {
        advisoryId: decision.advisory_id, decisionId: decision.decision_id, agentId: decision.agent_id, decision: decision.decision,
      });
      const row = inserted.rows[0];
      // Reject an inconsistent RETURNING row while the transaction can still roll back.
      if (decision.agent_id === 'A10' || decision.agent_id === 'A09' || decision.agent_id === 'A34') {
        const timestamp = row.recorded_at instanceof Date ? row.recorded_at.toISOString() : row.recorded_at;
        if (inserted.rows.length !== 1 || !sameA10Instant(timestamp, decision.recorded_at) ||
            !isDeepStrictEqual({ ...row, recorded_at: decision.recorded_at },
              decision.agent_id === 'A10' ? a10DecisionReceipt(decision) : decision)) {
          throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
        }
      }
      return {
        ...row,
        recorded_at: row.recorded_at instanceof Date ? row.recorded_at.toISOString() : row.recorded_at,
      };
    });
  }

  async listAdvisoryDecisions(
    tenantId: string,
    advisoryId: string,
  ): Promise<readonly WorkforceHumanDecisionRecord[]> {
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<Omit<WorkforceHumanDecisionRecord, 'recorded_at'> & { recorded_at: string | Date; matches_advisory: boolean }>(
          `SELECT decision_id, advisory_id, tenant_id, client_id, tax_case_id, tax_year,
                  agent_id, bound_evidence_fingerprint, bound_evidence_versions,
                  reviewer_uid, reviewer_role, decision, rationale,
                  synthetic_staging_gate_used, authoritative_mutation, ${reviewTimestamp('recorded_at')} AS recorded_at,
                  EXISTS (
                    SELECT 1 FROM ai_workforce_advisories a
                    WHERE a.tenant_id = ai_workforce_decisions.tenant_id
                      AND a.advisory_id = ai_workforce_decisions.advisory_id
                      AND a.client_id = ai_workforce_decisions.client_id
                      AND a.tax_case_id = ai_workforce_decisions.tax_case_id
                      AND a.tax_year = ai_workforce_decisions.tax_year
                      AND a.agent_id = ai_workforce_decisions.agent_id
                      AND a.evidence_fingerprint = ai_workforce_decisions.bound_evidence_fingerprint
                      AND a.evidence_pins = ai_workforce_decisions.bound_evidence_versions
                  ) AS matches_advisory
           FROM ai_workforce_decisions
           WHERE tenant_id = $1 AND advisory_id = $2
           ORDER BY ai_workforce_decisions.recorded_at DESC, decision_id DESC`,
          [tenantId, advisoryId],
        )
      ).rows;
      // Never let a returned agent label decide whether scope is checked.
      // A history must describe one advisory in one case, with distinct decisions.
      const first = rows[0];
      const seen = new Set<string>();
      for (const row of rows) {
        if (!first || !row || row.matches_advisory !== true || row.tenant_id !== tenantId || row.advisory_id !== advisoryId ||
            row.agent_id !== first.agent_id || row.client_id !== first.client_id ||
            row.tax_case_id !== first.tax_case_id || row.tax_year !== first.tax_year ||
            row.authoritative_mutation !== false || typeof row.decision_id !== 'string' ||
            !row.decision_id.trim() || seen.has(row.decision_id)) {
          throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
        }
        seen.add(row.decision_id);
      }
      return rows.map(({ matches_advisory: _match, ...row }) => ({
        ...row,
        recorded_at: row.recorded_at instanceof Date ? row.recorded_at.toISOString() : row.recorded_at,
      }));
    });
  }
}

// Project timestamptz as UTC text before the driver converts it to a millisecond Date.
// Retain the existing three-digit form for exact milliseconds.
function reviewTimestamp(column: 'recorded_at' | 'created_at'): string {
  return `regexp_replace(to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '000Z$', 'Z')`;
}

function mapAdvisoryRow(row: any): WorkforceAdvisoryOutput {
  // Check persisted policy before projecting the literal advisory contract.
  if ((row.agent_id === 'A10' || row.agent_id === 'A11') &&
      (row.human_review_required !== true || row.authoritative_mutation !== false ||
       row.external_submission_allowed !== false || !Array.isArray(row.permitted_decisions))) {
    throw new WorkforceError('WORKFORCE_ADVISORY_POLICY_MISMATCH', 503);
  }
  return {
    advisory_id: row.advisory_id,
    job_id: row.job_id ?? null,
    agent_id: row.agent_id,
    agent_name: row.agent_name,
    batch_id: row.batch_id,
    workflow_stage: Number(row.workflow_stage),
    scope: {
      tenant_id: row.tenant_id,
      client_id: row.client_id,
      tax_case_id: row.tax_case_id,
      tax_year: Number(row.tax_year),
    },
    status: row.status,
    summary: row.summary,
    findings: row.findings ?? [],
    structured_data: row.structured_data ?? {},
    evidence_pins: row.evidence_pins ?? [],
    evidence_fingerprint: row.evidence_fingerprint,
    authority_citations: row.authority_citations ?? [],
    required_reviewer_role: row.required_reviewer_role,
    permitted_decisions: row.permitted_decisions ?? [],
    output_audience: row.output_audience,
    human_review_required: true,
    authoritative_mutation: false,
    external_submission_allowed: false,
    created_at: row.precise_created_at ?? (typeof row.created_at === 'string' ? row.created_at : new Date(row.created_at).toISOString()),
    requested_by: row.requested_by,
  };
}
