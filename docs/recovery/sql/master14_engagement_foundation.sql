-- SUPERSEDED (Master Development 17.1, Phase 03). DO NOT APPLY.
-- These tables duplicated the canonical engagement authority: public.taxguard_engagements and
-- public.taxguard_tax_years (core schema 20260928000000, extended by proposal 20261012250000) with
-- public.taxguard_audit_log for audit. DurableEngagementRepository now uses those canonical tables, so
-- nothing reads or writes taxguard_durable_engagements, taxguard_durable_tax_years or
-- taxguard_durable_business_events. This file was never in docs/development/migration-execution-order.json.
-- It is kept unchanged below, pending confirmation that it was never applied to any database; if it was,
-- retire the tables only with a reviewed, data-preserving proposal.
-- Review-only additive schema; not a commissioned migration.
BEGIN;
CREATE TABLE public.taxguard_durable_engagements (
 tenant_id text NOT NULL,
 client_id text NOT NULL,
 engagement_id text NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','CLOSED')),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,client_id,engagement_id),
 FOREIGN KEY (tenant_id,client_id) REFERENCES public.taxguard_clients(tenant_id,client_id)
);
CREATE TABLE public.taxguard_durable_tax_years (
 tenant_id text NOT NULL,
 client_id text NOT NULL,
 engagement_id text NOT NULL,
 tax_year integer NOT NULL CHECK (tax_year BETWEEN 2000 AND 2200),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 active_stage integer NOT NULL DEFAULT 1 CHECK (active_stage BETWEEN 1 AND 18),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,client_id,engagement_id,tax_year),
 FOREIGN KEY (tenant_id,client_id,engagement_id) REFERENCES public.taxguard_durable_engagements(tenant_id,client_id,engagement_id)
);
CREATE TABLE public.taxguard_durable_business_events (
 event_id uuid PRIMARY KEY,
 tenant_id text NOT NULL,
 client_id text NOT NULL,
 engagement_id text NOT NULL,
 actor_uid text NOT NULL,
 event_type text NOT NULL CHECK (event_type IN ('ENGAGEMENT_CREATED','TAX_YEAR_CREATED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,client_id,engagement_id) REFERENCES public.taxguard_durable_engagements(tenant_id,client_id,engagement_id)
);
ALTER TABLE public.taxguard_durable_engagements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_durable_tax_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_durable_business_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_durable_engagements, public.taxguard_durable_tax_years, public.taxguard_durable_business_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.taxguard_durable_engagements, public.taxguard_durable_tax_years, public.taxguard_durable_business_events TO service_role;
COMMIT;
