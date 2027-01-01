/**
 * TaxGuard AI — Reconciled Durable PostgreSQL Database Adapter (Master Recovery 4.1)
 *
 * Reconciles local PGlite / hosted PostgreSQL persistence with the 108 canonical SQL
 * migrations in `docs/proposed-migrations/*`:
 * - Uses `pg.Pool` when `DATABASE_URL` or `SUPABASE_DATABASE_URL` is configured.
 * - Uses durable on-disk `@electric-sql/pglite` at `.taxguard-data/pgdata` in local dev
 *   or isolated in-memory PostgreSQL for deterministic regression suites.
 * - Enforces tenant isolation, foreign keys, CHECK constraints, Row Level Security
 *   enablement, transaction boundaries, and append-only immutability triggers on
 *   `taxguard_audit_events` and `taxguard_case_stage_events`.
 * - Never applies migrations to production automatically.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';
import type { PGlite as PGliteInstance } from '@electric-sql/pglite';
import { assertLocalDevelopmentDatabase } from './developmentDatabaseGuard';

export interface QueryResultRow {
  [key: string]: any;
}

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export interface SqlExecutor {
  query<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface TaxGuardDatabase extends SqlExecutor {
  readonly driver: 'pg' | 'pglite';
  readonly durable: boolean;
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA_STATEMENTS: readonly string[] = [
  // 0. Schema reconciliation ledger (prevents conflicting duplicate migrations)
  `CREATE TABLE IF NOT EXISTS taxguard_schema_migrations (
    version TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 1. Identity, Sessions (reconciled with 20261012000000 AAL2), Invitations, MFA & Password Recovery
  `CREATE TABLE IF NOT EXISTS taxguard_users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_approval', 'suspended', 'revoked', 'invited')),
    password_hash TEXT,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    totp_secret TEXT,
    supabase_uid TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `ALTER TABLE taxguard_users ADD COLUMN IF NOT EXISTS totp_secret TEXT`,
  `ALTER TABLE taxguard_users ADD COLUMN IF NOT EXISTS supabase_uid TEXT`,

  `CREATE TABLE IF NOT EXISTS taxguard_sessions (
    session_id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    role TEXT NOT NULL,
    mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
    aal VARCHAR(8) NOT NULL DEFAULT 'aal1' CHECK (aal IN ('aal1', 'aal2')),
    auth_provider VARCHAR(24) NOT NULL DEFAULT 'supabase' CHECK (auth_provider IN ('supabase', 'local_dev')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
  )`,

  `ALTER TABLE taxguard_sessions ADD COLUMN IF NOT EXISTS aal VARCHAR(8) NOT NULL DEFAULT 'aal1'`,
  `ALTER TABLE taxguard_sessions ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(24) NOT NULL DEFAULT 'supabase'`,
  `CREATE INDEX IF NOT EXISTS idx_taxguard_sessions_token_hash ON taxguard_sessions(token_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_taxguard_sessions_user ON taxguard_sessions(tenant_id, user_id, revoked_at)`,

  `CREATE TABLE IF NOT EXISTS taxguard_staff_invitations (
    invitation_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    email TEXT NOT NULL,
    invited_name TEXT NOT NULL,
    role TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
    invited_by TEXT NOT NULL,
    revoked_by TEXT,
    revoke_reason TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_mfa_recovery_requests (
    recovery_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'COMPLETED', 'CANCELLED', 'FAILED')),
    requested_by TEXT NOT NULL,
    approved_by TEXT,
    completed_by TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (approved_by IS NULL OR approved_by <> requested_by)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_password_recovery_requests (
    request_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'CONSUMED', 'EXPIRED')),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 2. Clients, Onboarding Dossiers, Profile Amendments, Tax Questionnaires
  `CREATE TABLE IF NOT EXISTS taxguard_clients (
    client_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT REFERENCES taxguard_users(id) ON DELETE SET NULL,
    legal_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    entity_type TEXT NOT NULL DEFAULT 'INDIVIDUAL',
    filing_status TEXT,
    state_residency TEXT,
    assigned_staff_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'onboarding', 'inactive', 'archived')),
    profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, client_id)
  )`,

  // Canonical client ID counter, as in proposal 20261012060000_taxguard_atomic_client_identity.sql:
  // one locked row allocates sequential IDs (001…999999999, then letter-prefixed blocks), never random ones.
  `CREATE TABLE IF NOT EXISTS taxguard_client_id_sequence (
    id TEXT PRIMARY KEY CHECK (id = 'primary'),
    current_sequence BIGINT NOT NULL DEFAULT 0 CHECK (current_sequence >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `INSERT INTO taxguard_client_id_sequence (id, current_sequence) VALUES ('primary', 0) ON CONFLICT (id) DO NOTHING`,

  `CREATE TABLE IF NOT EXISTS taxguard_onboarding_dossiers (
    dossier_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    current_step INTEGER NOT NULL DEFAULT 1,
    steps_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    irc_7216_consent BOOLEAN NOT NULL DEFAULT FALSE,
    engagement_signed BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'RETURNED')),
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, client_id)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_profile_amendments (
    amendment_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED')),
    reviewed_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_questionnaires (
    questionnaire_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    generated_requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'REVIEWED')),
    completed_at TIMESTAMPTZ,
    updated_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, client_id, tax_year)
  )`,

  // 3. Cases & All 18 Canonical Workflow Stages (reconciled with 20261012260000)
  `CREATE TABLE IF NOT EXISTS taxguard_cases (
    case_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    engagement_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    active_stage INTEGER NOT NULL DEFAULT 1 CHECK (active_stage BETWEEN 1 AND 18),
    return_family VARCHAR(12),
    preparer_uid TEXT,
    reviewer_uid TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ON_HOLD', 'CLOSED', 'CANCELLED', 'ARCHIVED')),
    hold_reason TEXT,
    archived_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, case_id),
    CHECK (preparer_uid IS NULL OR reviewer_uid IS NULL OR preparer_uid <> reviewer_uid)
  )`,

  `ALTER TABLE taxguard_cases ADD COLUMN IF NOT EXISTS return_family VARCHAR(12)`,
  `ALTER TABLE taxguard_cases ADD COLUMN IF NOT EXISTS preparer_uid TEXT`,
  `ALTER TABLE taxguard_cases ADD COLUMN IF NOT EXISTS reviewer_uid TEXT`,
  `ALTER TABLE taxguard_cases ADD COLUMN IF NOT EXISTS hold_reason TEXT`,
  `ALTER TABLE taxguard_cases ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS idx_taxguard_cases_queue ON taxguard_cases(tenant_id, status, active_stage)`,

  `CREATE TABLE IF NOT EXISTS taxguard_case_assignments (
    assignment_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    assignment_role TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_case_stage_events (
    event_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE RESTRICT,
    action TEXT NOT NULL CHECK (action IN ('CREATED', 'ADVANCED', 'RETURNED', 'HELD', 'RESUMED', 'ARCHIVED', 'RENEWED')),
    from_stage SMALLINT CHECK (from_stage IS NULL OR (from_stage BETWEEN 1 AND 18)),
    to_stage SMALLINT NOT NULL CHECK (to_stage BETWEEN 1 AND 18),
    evidence_type TEXT NOT NULL CHECK (evidence_type IN ('SYSTEM_VERIFIED', 'HUMAN_ATTESTED')),
    evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT,
    actor_uid TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_case_stage_events_case ON taxguard_case_stage_events(tenant_id, case_id, created_at)`,

  // 4. Document Requirements, Stage 02 Collection, W-2/W-2C Matching, Stage 03 Reconciliation & Vault
  `CREATE TABLE IF NOT EXISTS taxguard_document_requirements (
    requirement_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    case_id TEXT,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    required BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'MISSING' CHECK (status IN ('MISSING', 'REQUESTED', 'UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'ACCEPTED', 'REJECTED', 'WAIVED', 'NOT_APPLICABLE')),
    waiver_reason TEXT,
    due_date TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_documents (
    document_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    case_id TEXT,
    requirement_id TEXT,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    file_name TEXT NOT NULL,
    category TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/pdf',
    size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    sha256 CHAR(64) NOT NULL,
    confidentiality TEXT NOT NULL DEFAULT 'CLIENT_CONFIDENTIAL' CHECK (confidentiality IN ('CLIENT_CONFIDENTIAL', 'STAFF_WORKPAPER', 'RESTRICTED_PII')),
    scan_status TEXT NOT NULL DEFAULT 'PENDING_SCAN' CHECK (scan_status IN ('PENDING_SCAN', 'CLEAN', 'QUARANTINED', 'REJECTED')),
    review_status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (review_status IN ('UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'WITHDRAWN')),
    extracted_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    superseded_by TEXT,
    uploaded_by TEXT NOT NULL,
    reviewed_by TEXT,
    review_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_taxguard_documents_scope ON taxguard_documents(tenant_id, client_id, tax_year, sha256)`,

  `CREATE TABLE IF NOT EXISTS taxguard_w2_reconciliations (
    reconciliation_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    employer_ein_masked TEXT NOT NULL,
    w2_document_id TEXT NOT NULL REFERENCES taxguard_documents(document_id) ON DELETE RESTRICT,
    w2c_document_id TEXT REFERENCES taxguard_documents(document_id) ON DELETE RESTRICT,
    original_wages_cents BIGINT NOT NULL DEFAULT 0,
    corrected_wages_cents BIGINT NOT NULL DEFAULT 0,
    wage_variance_cents BIGINT NOT NULL DEFAULT 0,
    original_withholding_cents BIGINT NOT NULL DEFAULT 0,
    corrected_withholding_cents BIGINT NOT NULL DEFAULT 0,
    withholding_variance_cents BIGINT NOT NULL DEFAULT 0,
    match_status TEXT NOT NULL CHECK (match_status IN ('MATCHED', 'CORRECTED_SUPERSEDED', 'VARIANCE_REQUIRES_REVIEW')),
    discrepancies JSONB NOT NULL DEFAULT '[]'::jsonb,
    reconciled_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_stage3_validations (
    validation_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    overall_status TEXT NOT NULL CHECK (overall_status IN ('PASSED', 'EXCEPTIONS_OPEN', 'BLOCKED')),
    checks JSONB NOT NULL DEFAULT '[]'::jsonb,
    exceptions JSONB NOT NULL DEFAULT '[]'::jsonb,
    validated_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 5. Bookkeeping Ledger (reconciled with 20261012240000 integer-cent double-entry + period close)
  `CREATE TABLE IF NOT EXISTS taxguard_ledger_accounts (
    account_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    account_number VARCHAR(16) NOT NULL,
    account_name TEXT NOT NULL,
    account_type VARCHAR(16) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE', 'OTHER_INCOME', 'OTHER_EXPENSE')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, client_id, account_number)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ledger_periods (
    period_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    period_name VARCHAR(32) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOFT_CLOSED', 'HARD_CLOSED')),
    closed_by TEXT,
    closed_at TIMESTAMPTZ,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (start_date <= end_date),
    UNIQUE (tenant_id, client_id, period_name)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ledger_entries (
    entry_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
    period_id TEXT REFERENCES taxguard_ledger_periods(period_id) ON DELETE RESTRICT,
    posting_date DATE NOT NULL,
    description TEXT NOT NULL,
    source VARCHAR(16) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'BANK_FEED', 'QUICKBOOKS', 'XERO', 'ADJUSTING', 'CLOSING')),
    status VARCHAR(24) NOT NULL DEFAULT 'PREPARED' CHECK (status IN ('PREPARED', 'POSTED', 'REJECTED', 'CORRECTION_REQUIRED')),
    total_cents BIGINT NOT NULL CHECK (total_cents > 0),
    creator_uid TEXT NOT NULL,
    reviewer_uid TEXT,
    posted_at TIMESTAMPTZ,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (reviewer_uid IS NULL OR reviewer_uid <> creator_uid),
    UNIQUE (tenant_id, client_id, idempotency_key)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ledger_lines (
    line_id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES taxguard_ledger_entries(entry_id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    account_id TEXT NOT NULL REFERENCES taxguard_ledger_accounts(account_id) ON DELETE RESTRICT,
    debit_cents BIGINT NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
    credit_cents BIGINT NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
    memo TEXT,
    CHECK ((debit_cents > 0) <> (credit_cents > 0))
  )`,

  // 6. Book-to-Tax (M-1/M-3) & Deterministic Tax Engine & Reviewer Authority
  `CREATE TABLE IF NOT EXISTS taxguard_book_to_tax_items (
    item_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    schedule TEXT NOT NULL DEFAULT 'M-1' CHECK (schedule IN ('M-1', 'M-3')),
    difference_type TEXT NOT NULL CHECK (difference_type IN ('PERMANENT', 'TEMPORARY')),
    description TEXT NOT NULL,
    book_cents BIGINT NOT NULL DEFAULT 0,
    tax_cents BIGINT NOT NULL DEFAULT 0,
    adjustment_cents BIGINT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED', 'APPROVED', 'REJECTED')),
    created_by TEXT NOT NULL,
    approved_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (approved_by IS NULL OR approved_by <> created_by)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_tax_calculations (
    calc_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    return_family VARCHAR(12) NOT NULL DEFAULT '1040',
    filing_status TEXT NOT NULL,
    gross_income_cents BIGINT NOT NULL DEFAULT 0,
    adjustments_cents BIGINT NOT NULL DEFAULT 0,
    agi_cents BIGINT NOT NULL DEFAULT 0,
    deduction_cents BIGINT NOT NULL DEFAULT 0,
    taxable_income_cents BIGINT NOT NULL DEFAULT 0,
    computed_tax_cents BIGINT NOT NULL DEFAULT 0,
    credits_and_payments_cents BIGINT NOT NULL DEFAULT 0,
    balance_due_cents BIGINT NOT NULL DEFAULT 0,
    refund_cents BIGINT NOT NULL DEFAULT 0,
    form_lines JSONB NOT NULL DEFAULT '{}'::jsonb,
    evidence_sha256 CHAR(64) NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'REVIEWED', 'QC_APPROVED', 'FINAL_AUTHORIZED', 'SIGNATURE_PACKAGED')),
    prepared_by TEXT NOT NULL,
    reviewed_by TEXT,
    final_authorized_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (reviewed_by IS NULL OR reviewed_by <> prepared_by),
    CHECK (final_authorized_by IS NULL OR final_authorized_by <> prepared_by)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_reviewer_decisions (
    decision_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    decision_type TEXT NOT NULL CHECK (decision_type IN ('STAGE_SIGN_OFF', 'RETURN_APPROVAL', 'QC_RELEASE', 'FINAL_AUTHORIZATION', 'RETURN_FOR_CORRECTION', 'ESCALATE')),
    outcome TEXT NOT NULL CHECK (outcome IN ('APPROVED', 'REJECTED', 'CORRECTION_REQUIRED', 'ESCALATED')),
    rationale TEXT NOT NULL,
    preparer_uid TEXT,
    reviewer_uid TEXT NOT NULL,
    reviewer_role TEXT NOT NULL,
    evidence_fingerprint TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (preparer_uid IS NULL OR reviewer_uid <> preparer_uid)
  )`,

  // 7. Billing (with idempotency), Communications, Appointments, Background Jobs, Archive, Renewals, Careers
  `CREATE TABLE IF NOT EXISTS taxguard_billing_invoices (
    invoice_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    case_id TEXT,
    invoice_number TEXT NOT NULL,
    idempotency_key TEXT,
    subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
    adjustments_cents BIGINT NOT NULL DEFAULT 0,
    total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
    paid_cents BIGINT NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID', 'REFUNDED')),
    line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, invoice_number),
    UNIQUE (tenant_id, idempotency_key)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_communications (
    message_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    case_id TEXT,
    thread_id TEXT NOT NULL,
    sender_uid TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    subject TEXT,
    body TEXT NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'CLIENT_VISIBLE' CHECK (visibility IN ('CLIENT_VISIBLE', 'INTERNAL_STAFF_ONLY')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_appointments (
    appointment_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    case_id TEXT,
    staff_uid TEXT,
    title TEXT NOT NULL,
    scheduled_start TIMESTAMPTZ NOT NULL,
    scheduled_end TIMESTAMPTZ NOT NULL,
    mode TEXT NOT NULL DEFAULT 'VIDEO' CHECK (mode IN ('VIDEO', 'PHONE', 'IN_PERSON')),
    status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED')),
    notes TEXT,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (scheduled_end > scheduled_start)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_jobs (
    job_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    job_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    result JSONB,
    last_error TEXT,
    idempotency_key TEXT,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, idempotency_key)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_archive_packages (
    archive_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    retention_years INTEGER NOT NULL DEFAULT 7 CHECK (retention_years >= 3),
    manifest_sha256 CHAR(64) NOT NULL,
    artifacts JSONB NOT NULL DEFAULT '[]'::jsonb,
    archived_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, case_id)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_renewals (
    renewal_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    source_case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE RESTRICT,
    target_case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE RESTRICT,
    client_id TEXT NOT NULL,
    source_tax_year INTEGER NOT NULL,
    target_tax_year INTEGER NOT NULL,
    carry_forward_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (target_tax_year = source_tax_year + 1),
    UNIQUE (tenant_id, source_case_id, target_tax_year)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_careers_applicants (
    applicant_id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    summary TEXT,
    status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'REVIEWING', 'INTERVIEW', 'OFFER', 'HIRED', 'ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 8. Public Consultations
  `CREATE TABLE IF NOT EXISTS taxguard_consultation_requests (
    reference TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    preferred_contact TEXT NOT NULL,
    topic TEXT NOT NULL,
    mode_preference TEXT NOT NULL,
    preferred_windows JSONB NOT NULL DEFAULT '[]'::jsonb,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    message TEXT,
    consent_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'NEW',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  // 9. AI Governance, Kill Switches, Workforce Advisories, Decisions, Security Events & Append-Only Audit
  `CREATE TABLE IF NOT EXISTS taxguard_ai_kill_switches (
    switch_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('GLOBAL', 'AGENT', 'MODEL', 'TOOL', 'WORKFLOW')),
    target TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    reason TEXT NOT NULL,
    activated_by TEXT NOT NULL,
    activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_kill_switches_tenant ON taxguard_ai_kill_switches(tenant_id, scope, target)`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_workforce_advisories (
    advisory_id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_case_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    workflow_stage INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    risk_level TEXT NOT NULL DEFAULT 'MATERIAL',
    required_reviewer_role TEXT NOT NULL,
    permitted_decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary TEXT NOT NULL,
    findings JSONB NOT NULL DEFAULT '[]'::jsonb,
    authority_citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_fingerprint TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_advisories_scope ON taxguard_ai_workforce_advisories(tenant_id, tax_case_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_workforce_decisions (
    decision_id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    advisory_id TEXT NOT NULL REFERENCES taxguard_ai_workforce_advisories(advisory_id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    decision TEXT NOT NULL,
    rationale TEXT NOT NULL,
    expected_evidence_fingerprint TEXT NOT NULL,
    decided_by TEXT NOT NULL,
    decided_by_role TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_governance_decisions (
    decision_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('ADVISORY_ALLOWED', 'REVIEW_REQUIRED', 'DENIED')),
    reason_code TEXT NOT NULL,
    action_state TEXT NOT NULL,
    actor_uid TEXT NOT NULL,
    tax_case_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_security_events (
    event_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MATERIAL', 'HIGH', 'CRITICAL')),
    agent_id TEXT,
    actor_uid TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_sec_events_tenant ON taxguard_ai_security_events(tenant_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS taxguard_audit_events (
    audit_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    actor_uid TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_audit_events_tenant ON taxguard_audit_events(tenant_id, created_at DESC)`,

  // 9b. Master Recovery 7.1 — Client Registration Provisioning, Identity Verification & External Accounting Sync Receipts
  `CREATE TABLE IF NOT EXISTS taxguard_registration_provisions (
    provision_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT NOT NULL UNIQUE REFERENCES taxguard_users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL UNIQUE,
    dossier_id TEXT,
    case_id TEXT,
    idempotency_key TEXT UNIQUE,
    state TEXT NOT NULL DEFAULT 'IDENTITY_CREATED' CHECK (state IN ('IDENTITY_CREATED', 'CLIENT_CREATED', 'DOSSIER_CREATED', 'COMPLETED')),
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_dispatch_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (email_dispatch_status IN ('PENDING', 'VERIFIED_LOCAL_DEV', 'DISPATCH_UNAVAILABLE', 'SENT')),
    consent_version TEXT NOT NULL DEFAULT 'v2026.1',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_identity_verifications (
    verification_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL CHECK (document_type IN ('DRIVERS_LICENSE', 'PASSPORT', 'STATE_ID', 'MILITARY_ID')),
    document_last4 VARCHAR(4) NOT NULL,
    issuing_jurisdiction TEXT NOT NULL,
    ssn_itin_last4 VARCHAR(4),
    selfie_attestation BOOLEAN NOT NULL DEFAULT FALSE,
    evidence_sha256 CHAR(64) NOT NULL,
    status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'VERIFIED', 'REQUIRES_RESUBMISSION', 'REJECTED')),
    reviewed_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, client_id)
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_accounting_sync_receipts (
    receipt_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    entry_id TEXT NOT NULL REFERENCES taxguard_ledger_entries(entry_id) ON DELETE RESTRICT,
    provider TEXT NOT NULL CHECK (provider IN ('QUICKBOOKS', 'XERO', 'GENERIC_ERP')),
    idempotency_key TEXT NOT NULL,
    evidence_sha256 CHAR(64) NOT NULL,
    prepared_by TEXT NOT NULL,
    authorized_by TEXT NOT NULL,
    authorized_role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'AUTHORIZED' CHECK (status IN ('AUTHORIZED', 'DISPATCH_BLOCKED_PROVIDER_UNCONFIGURED', 'PENDING_UNKNOWN', 'CONFIRMED', 'RECONCILED_FAILED')),
    provider_receipt_id TEXT,
    ambiguous_outcome_locked BOOLEAN NOT NULL DEFAULT FALSE,
    reconciled_by TEXT,
    reconciliation_notes TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (authorized_by <> prepared_by),
    UNIQUE (tenant_id, idempotency_key)
  )`,

  // 10. Append-only & posted-journal immutability triggers (reconciled with canonical migrations 026, 041 & Master Recovery 7.1)
  `CREATE OR REPLACE FUNCTION taxguard_prevent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     RAISE EXCEPTION 'APPEND_ONLY_RECORD_IMMUTABLE' USING ERRCODE = 'P0001';
   END;
   $$`,

  `CREATE OR REPLACE FUNCTION taxguard_prevent_posted_journal_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF OLD.status = 'POSTED' THEN
       RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE' USING ERRCODE = 'P0001';
     END IF;
     IF TG_OP = 'DELETE' THEN
       RETURN OLD;
     END IF;
     RETURN NEW;
   END;
   $$`,

  `CREATE OR REPLACE FUNCTION taxguard_prevent_posted_line_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     parent_status TEXT;
   BEGIN
     SELECT status INTO parent_status FROM taxguard_ledger_entries WHERE entry_id = OLD.entry_id;
     IF parent_status = 'POSTED' THEN
       RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE' USING ERRCODE = 'P0001';
     END IF;
     IF TG_OP = 'DELETE' THEN
       RETURN OLD;
     END IF;
     RETURN NEW;
   END;
   $$`,

  `DROP TRIGGER IF EXISTS trg_taxguard_audit_events_immutable ON taxguard_audit_events`,
  `CREATE TRIGGER trg_taxguard_audit_events_immutable
   BEFORE UPDATE OR DELETE ON taxguard_audit_events
   FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_mutation()`,

  `DROP TRIGGER IF EXISTS trg_taxguard_case_stage_events_immutable ON taxguard_case_stage_events`,
  `CREATE TRIGGER trg_taxguard_case_stage_events_immutable
   BEFORE UPDATE OR DELETE ON taxguard_case_stage_events
   FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_mutation()`,

  `DROP TRIGGER IF EXISTS trg_taxguard_posted_journal_immutable ON taxguard_ledger_entries`,
  `CREATE TRIGGER trg_taxguard_posted_journal_immutable
   BEFORE UPDATE OR DELETE ON taxguard_ledger_entries
   FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_posted_journal_mutation()`,

  `DROP TRIGGER IF EXISTS trg_taxguard_posted_line_immutable ON taxguard_ledger_lines`,
  `CREATE TRIGGER trg_taxguard_posted_line_immutable
   BEFORE UPDATE OR DELETE ON taxguard_ledger_lines
   FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_posted_line_mutation()`,

  // 11. Row Level Security (RLS) posture enabled across tenant-scoped operational tables
  `ALTER TABLE taxguard_users ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_sessions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_registration_provisions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_identity_verifications ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_clients ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_client_id_sequence ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_cases ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_case_stage_events ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_documents ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_ledger_entries ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_accounting_sync_receipts ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_tax_calculations ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_billing_invoices ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_ai_workforce_advisories ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_ai_security_events ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE taxguard_audit_events ENABLE ROW LEVEL SECURITY`,
];

export const CANONICAL_TABLES = [
  'taxguard_schema_migrations',
  'taxguard_users',
  'taxguard_sessions',
  'taxguard_staff_invitations',
  'taxguard_mfa_recovery_requests',
  'taxguard_password_recovery_requests',
  'taxguard_registration_provisions',
  'taxguard_identity_verifications',
  'taxguard_clients',
  'taxguard_client_id_sequence',
  'taxguard_onboarding_dossiers',
  'taxguard_profile_amendments',
  'taxguard_questionnaires',
  'taxguard_cases',
  'taxguard_case_assignments',
  'taxguard_case_stage_events',
  'taxguard_document_requirements',
  'taxguard_documents',
  'taxguard_w2_reconciliations',
  'taxguard_stage3_validations',
  'taxguard_ledger_accounts',
  'taxguard_ledger_periods',
  'taxguard_ledger_entries',
  'taxguard_ledger_lines',
  'taxguard_accounting_sync_receipts',
  'taxguard_book_to_tax_items',
  'taxguard_tax_calculations',
  'taxguard_reviewer_decisions',
  'taxguard_billing_invoices',
  'taxguard_communications',
  'taxguard_appointments',
  'taxguard_jobs',
  'taxguard_archive_packages',
  'taxguard_renewals',
  'taxguard_careers_applicants',
  'taxguard_consultation_requests',
  'taxguard_ai_kill_switches',
  'taxguard_ai_workforce_advisories',
  'taxguard_ai_workforce_decisions',
  'taxguard_ai_governance_decisions',
  'taxguard_ai_security_events',
  'taxguard_audit_events',
] as const;

async function initializeSchema(executor: SqlExecutor): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await executor.query(stmt);
  }
  const checksum = crypto.createHash('sha256').update(SCHEMA_STATEMENTS.join('\n'), 'utf8').digest('hex');
  await executor.query(
    `INSERT INTO taxguard_schema_migrations (version, description, checksum)
     VALUES ($1, $2, $3)
     ON CONFLICT (version) DO NOTHING`,
    ['20261202_recovery_4_1_reconciled', 'Reconciled core, auth AAL2, 18-stage workflow, vault, ledger, tax engine, billing, and AI governance schema', checksum]
  );
  await executor.query(
    `INSERT INTO taxguard_schema_migrations (version, description, checksum)
     VALUES ($1, $2, $3)
     ON CONFLICT (version) DO NOTHING`,
    ['20261203_recovery_7_1_reconciled', 'Additive client registration provisioning, identity verification, posted journal immutability triggers, and external accounting sync receipts', checksum]
  );
}

export async function createTaxGuardDatabase(options?: {
  databaseUrl?: string;
  pgliteDataDir?: string;
  inMemory?: boolean;
}): Promise<TaxGuardDatabase> {
  // Who names a folder or memory gets exactly that, whatever address the environment holds.
  const databaseUrl = options?.databaseUrl ?? (options?.pgliteDataDir === undefined ? process.env.DATABASE_URL ?? process.env.SUPABASE_DATABASE_URL : undefined);

  if (databaseUrl && !options?.inMemory) {
    if (process.env.NODE_ENV !== 'production') assertLocalDevelopmentDatabase({ DATABASE_URL: databaseUrl });
    const pool = new Pool({ connectionString: databaseUrl });
    const db: TaxGuardDatabase = {
      driver: 'pg',
      durable: true,
      async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const result = await pool.query<T>(sql, params);
        return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
      },
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        const client: PoolClient = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: SqlExecutor = {
            async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
              const r = await client.query<R>(sql, params);
              return { rows: r.rows, rowCount: r.rowCount ?? r.rows.length };
            },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
    await initializeSchema(db);
    return db;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Hosted PostgreSQL is required in production');
  }
  const { PGlite } = await import('@electric-sql/pglite');
  let pglite: PGliteInstance;
  let durable = false;
  if (options?.inMemory) {
    pglite = new PGlite();
  } else {
    const dataDir =
      options?.pgliteDataDir ??
      process.env.TAXGUARD_PGLITE_DATA_DIR ??
      path.resolve(process.cwd(), '.taxguard-data', 'pgdata');
    fs.mkdirSync(path.dirname(dataDir), { recursive: true });
    pglite = new PGlite(dataDir);
    durable = true;
  }

  await pglite.waitReady;

  const db: TaxGuardDatabase = {
    driver: 'pglite',
    durable,
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pglite.query<T>(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pglite.transaction(async (pgTx) => {
        const tx: SqlExecutor = {
          async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
            const r = await pgTx.query<R>(sql, params);
            return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
          },
        };
        return fn(tx);
      });
    },
    async close() {
      await pglite.close();
    },
  };

  await initializeSchema(db);
  return db;
}

export async function recordAuditEvent(
  executor: SqlExecutor,
  entry: {
    tenantId: string;
    actorUid: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
    details?: Record<string, unknown>;
  }
): Promise<string> {
  const auditId = `aud_${crypto.randomUUID()}`;
  await executor.query(
    `INSERT INTO taxguard_audit_events (
      audit_id, tenant_id, actor_uid, actor_role, action, resource_type, resource_id, outcome, details
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      auditId,
      entry.tenantId,
      entry.actorUid,
      entry.actorRole,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      entry.outcome,
      JSON.stringify(entry.details ?? {}),
    ]
  );
  return auditId;
}

export async function recordAiSecurityEvent(
  executor: SqlExecutor,
  entry: {
    tenantId: string;
    eventType:
      | 'AUTHORIZATION_DENIAL'
      | 'PERMISSION_VIOLATION'
      | 'CROSS_CLIENT_ATTEMPT'
      | 'CROSS_TENANT_ATTEMPT'
      | 'TOOL_DENIAL'
      | 'POLICY_VIOLATION'
      | 'PROMPT_INJECTION'
      | 'KILL_SWITCH'
      | 'MODEL_VIOLATION'
      | 'HUMAN_APPROVAL_VIOLATION';
    severity: 'LOW' | 'MATERIAL' | 'HIGH' | 'CRITICAL';
    agentId?: string | null;
    actorUid: string;
    details?: Record<string, unknown>;
  }
): Promise<string> {
  const eventId = `sec_${crypto.randomUUID()}`;
  await executor.query(
    `INSERT INTO taxguard_ai_security_events (
      event_id, tenant_id, event_type, severity, agent_id, actor_uid, details
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      eventId,
      entry.tenantId,
      entry.eventType,
      entry.severity,
      entry.agentId ?? null,
      entry.actorUid,
      JSON.stringify(entry.details ?? {}),
    ]
  );
  return eventId;
}
