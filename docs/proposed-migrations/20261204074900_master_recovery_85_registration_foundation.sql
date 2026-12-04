-- Staging-applied foundation; pending full schema compatibility and production approval.
SET LOCAL search_path TO public;
CREATE TABLE IF NOT EXISTS taxguard_users (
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
  );
ALTER TABLE public.taxguard_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_users FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS taxguard_registration_provisions (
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
  );
ALTER TABLE public.taxguard_registration_provisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_registration_provisions FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS taxguard_identity_verifications (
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
  );
ALTER TABLE public.taxguard_identity_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_identity_verifications FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS taxguard_onboarding_dossiers (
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
  );
ALTER TABLE public.taxguard_onboarding_dossiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_onboarding_dossiers FROM PUBLIC, anon, authenticated;
