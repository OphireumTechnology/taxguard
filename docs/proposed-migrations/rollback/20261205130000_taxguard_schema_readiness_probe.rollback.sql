-- Rollback for 20261205130000_taxguard_schema_readiness_probe.sql. Removes the read-only probe; no data is affected.
-- After rollback the route cutover gate and production practice store report SCHEMA_PROBE_NOT_INSTALLED (fail closed).
DROP FUNCTION IF EXISTS public.taxguard_schema_readiness(text[], text[], text[]);
