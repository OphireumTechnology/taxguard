-- ============================================================================
-- TaxGuard MC34: payment provider events, settlement and reconciliation
-- ============================================================================
-- Proposal only: requires owner review before staging. No existing row changes.
--   1. Every signed provider event about a payment, refund or dispute is kept
--      once in an append-only ledger. The server verifies the signature first.
--   2. A settlement pays the invoice it names, in full or in part, once per
--      provider payment. Money that cannot be applied (wrong currency, closed
--      invoice, more than the balance) is kept as REVIEW_REQUIRED, never lost
--      and never forced onto an invoice.
--   3. Refunds and disputes are recorded only. They never change an invoice: a
--      manager records the refund with taxguard_bill_refund_keyed.
--   4. taxguard_pay_reconciliation shows managers every difference between the
--      provider's events and the invoices.
-- The practice and the client come from the invoice, never from the event.
-- Rollback: docs/proposed-migrations/rollback/20261224100000_taxguard_payment_provider_events.rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.taxguard_payment_provider_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT,
  client_id VARCHAR(64) NOT NULL,
  invoice_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_invoices(id) ON DELETE RESTRICT,
  provider VARCHAR(32) NOT NULL CHECK (provider = 'stripe'),
  provider_event_id VARCHAR(255) NOT NULL,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('SETTLEMENT','REFUND','DISPUTE')),
  provider_payment_id VARCHAR(128) NOT NULL,
  provider_object_id VARCHAR(128) NOT NULL,
  state VARCHAR(16) NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  live BOOLEAN NOT NULL,
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('APPLIED','DUPLICATE','RECORDED','REVIEW_REQUIRED')),
  review_reason VARCHAR(64),
  payment_id VARCHAR(128),
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_taxguard_payment_provider_event UNIQUE (provider, provider_event_id),
  CONSTRAINT chk_taxguard_payment_event_state CHECK (
    (kind = 'SETTLEMENT' AND state = 'SUCCEEDED') OR (kind = 'REFUND' AND state IN ('SUCCEEDED','FAILED')) OR
    (kind = 'DISPUTE' AND state IN ('OPEN','WON','LOST','CLOSED'))),
  CONSTRAINT chk_taxguard_payment_event_review CHECK ((outcome = 'REVIEW_REQUIRED') = (review_reason IS NOT NULL)),
  CONSTRAINT chk_taxguard_payment_event_applied CHECK ((outcome = 'APPLIED') = (payment_id IS NOT NULL))
);
-- One provider payment settles once, whichever of its events arrives first.
CREATE UNIQUE INDEX IF NOT EXISTS uq_taxguard_payment_event_settlement ON public.taxguard_payment_provider_events(provider, provider_payment_id)
  WHERE kind = 'SETTLEMENT' AND outcome <> 'DUPLICATE';
CREATE INDEX IF NOT EXISTS idx_taxguard_payment_events_tenant ON public.taxguard_payment_provider_events(tenant_id, provider_payment_id, kind);
ALTER TABLE public.taxguard_payment_provider_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_payment_provider_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_pay_events_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'PAYMENT_EVENT_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
REVOKE ALL ON FUNCTION public.taxguard_pay_events_immutable() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_taxguard_payment_events_immutable ON public.taxguard_payment_provider_events;
CREATE TRIGGER trg_taxguard_payment_events_immutable BEFORE UPDATE OR DELETE ON public.taxguard_payment_provider_events
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_pay_events_immutable();
DROP TRIGGER IF EXISTS trg_taxguard_payment_events_no_truncate ON public.taxguard_payment_provider_events;
CREATE TRIGGER trg_taxguard_payment_events_no_truncate BEFORE TRUNCATE ON public.taxguard_payment_provider_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_pay_events_immutable();

-- Server only, after the signature check. Names no person: the provider is the actor.
CREATE OR REPLACE FUNCTION public.taxguard_pay_apply_event(p_provider text, p_event_id text, p_kind text, p_payment text, p_object text, p_state text,
  p_invoice text, p_amount_minor bigint, p_currency text, p_live boolean, p_occurred timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE prior public.taxguard_payment_provider_events; settled public.taxguard_payment_provider_events; i public.taxguard_invoices;
  result text := 'RECORDED'; why text; pid text; amount numeric; paid numeric; actor text := 'provider:' || p_provider;
BEGIN
  IF p_provider IS DISTINCT FROM 'stripe' OR p_event_id IS NULL OR p_event_id !~ '^[A-Za-z0-9_-]{1,255}$' OR
     p_kind IS NULL OR p_kind NOT IN ('SETTLEMENT','REFUND','DISPUTE') OR p_payment IS NULL OR p_payment !~ '^[A-Za-z0-9_-]{3,100}$' OR
     p_object IS NULL OR p_object !~ '^[A-Za-z0-9_-]{3,128}$' OR p_state IS NULL OR p_amount_minor IS NULL OR p_amount_minor <= 0 OR
     p_amount_minor > 1000000000000 OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' OR p_live IS NULL OR p_occurred IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_EVENT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  -- Everything about one provider payment happens one event at a time.
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('provider-payment', p_provider, p_payment)::text, 0));
  SELECT * INTO prior FROM public.taxguard_payment_provider_events WHERE provider = p_provider AND provider_event_id = p_event_id;
  IF FOUND THEN
    IF (prior.kind, prior.provider_payment_id, prior.provider_object_id, prior.state, prior.amount_minor, prior.currency::text, prior.live)
       IS DISTINCT FROM (p_kind, p_payment, p_object, p_state, p_amount_minor, p_currency, p_live) THEN
      RAISE EXCEPTION 'PAYMENT_EVENT_CONFLICT' USING ERRCODE = 'P0001';
    END IF;
    RETURN jsonb_build_object('outcome', prior.outcome, 'reviewReason', prior.review_reason, 'invoiceId', prior.invoice_id, 'replayed', true);
  END IF;
  SELECT * INTO settled FROM public.taxguard_payment_provider_events
    WHERE provider = p_provider AND provider_payment_id = p_payment AND kind = 'SETTLEMENT' AND outcome <> 'DUPLICATE';

  IF p_kind = 'SETTLEMENT' THEN
    SELECT * INTO i FROM public.taxguard_invoices WHERE id = p_invoice FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_INVOICE_UNKNOWN' USING ERRCODE = 'P0001'; END IF;
    amount := p_amount_minor::numeric / 100;
    IF settled.id IS NOT NULL THEN
      IF (settled.invoice_id, settled.amount_minor, settled.currency::text) IS DISTINCT FROM (i.id::varchar, p_amount_minor, p_currency) THEN
        RAISE EXCEPTION 'PAYMENT_EVENT_CONFLICT' USING ERRCODE = 'P0001';
      END IF;
      result := 'DUPLICATE';
    ELSIF p_currency <> 'USD' OR upper(btrim(i.currency)) <> p_currency THEN result := 'REVIEW_REQUIRED'; why := 'CURRENCY_MISMATCH';
    ELSIF i.status NOT IN ('ISSUED','PARTIALLY_PAID','PAST_DUE') THEN result := 'REVIEW_REQUIRED'; why := 'INVOICE_NOT_PAYABLE';
    ELSIF amount > i.balance_due THEN result := 'REVIEW_REQUIRED'; why := 'EXCEEDS_BALANCE';
    ELSE
      result := 'APPLIED';
      pid := left('pay_' || encode(sha256(convert_to(i.tenant_id || '|' || p_provider || '|' || p_payment, 'UTF8')), 'hex'), 68);
      INSERT INTO public.taxguard_invoice_payments(id, tenant_id, invoice_id, client_id, amount, payment_method, status, provider, provider_transaction_id, idempotency_key, recorded_by)
        VALUES (pid, i.tenant_id, i.id, i.client_id, amount, 'STRIPE', 'SETTLED', p_provider, p_payment, p_provider || ':' || p_payment, actor);
      paid := i.amount_paid + amount;
      UPDATE public.taxguard_invoices SET amount_paid = paid, balance_due = total - paid, status = CASE WHEN total - paid = 0 THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
        row_version = row_version + 1, updated_at = now() WHERE id = i.id;
    END IF;
  ELSE
    -- The provider repeats an event that is refused, so a refund that overtakes its payment is not lost.
    IF settled.id IS NULL THEN RAISE EXCEPTION 'PAYMENT_NOT_YET_KNOWN' USING ERRCODE = 'P0001'; END IF;
    IF settled.currency::text <> p_currency OR settled.live <> p_live OR p_amount_minor > settled.amount_minor THEN
      RAISE EXCEPTION 'PAYMENT_EVENT_CONFLICT' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO i FROM public.taxguard_invoices WHERE id = settled.invoice_id;
  END IF;

  INSERT INTO public.taxguard_payment_provider_events(tenant_id, client_id, invoice_id, provider, provider_event_id, kind, provider_payment_id, provider_object_id,
      state, amount_minor, currency, live, outcome, review_reason, payment_id, occurred_at)
    VALUES (i.tenant_id, i.client_id, i.id, p_provider, p_event_id, p_kind, p_payment, p_object, p_state, p_amount_minor, p_currency, p_live, result, why, pid, p_occurred);
  PERFORM public.taxguard_bill_audit(i.tenant_id, i.client_id, actor, 'provider', 'PAYMENT_PROVIDER_EVENT', jsonb_build_object('invoiceId', i.id, 'kind', p_kind,
    'state', p_state, 'outcome', result, 'reviewReason', why, 'paymentId', pid, 'amountMinor', p_amount_minor, 'currency', p_currency));
  RETURN jsonb_build_object('outcome', result, 'reviewReason', why, 'invoiceId', i.id, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_pay_apply_event(text,text,text,text,text,text,text,bigint,text,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_pay_apply_event(text,text,text,text,text,text,text,bigint,text,boolean,timestamptz) TO service_role;

-- Managers of the practice only. One line per provider payment that needs a person; newest first.
CREATE OR REPLACE FUNCTION public.taxguard_pay_reconciliation(p_tenant text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text;
BEGIN
  r := public.taxguard_practice_actor(p_tenant, p_actor);
  IF NOT public.taxguard_practice_is_manager(r) THEN RAISE EXCEPTION 'BILLING_MANAGER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  RETURN (WITH settled AS (
      SELECT * FROM public.taxguard_payment_provider_events WHERE tenant_id = p_tenant AND kind = 'SETTLEMENT' AND outcome <> 'DUPLICATE'
    ), refunds AS (
      -- A refund that failed once has returned nothing, whatever arrived before or after.
      SELECT provider_payment_id, sum(amount_minor) AS minor FROM (
        SELECT provider_payment_id, provider_object_id, max(amount_minor) AS amount_minor FROM public.taxguard_payment_provider_events
          WHERE tenant_id = p_tenant AND kind = 'REFUND' GROUP BY 1, 2 HAVING NOT bool_or(state = 'FAILED')) x GROUP BY 1
    ), disputes AS (
      -- A decision outranks every open state, however late the open state arrives.
      SELECT DISTINCT ON (provider_payment_id, provider_object_id) provider_payment_id, state, amount_minor FROM public.taxguard_payment_provider_events
        WHERE tenant_id = p_tenant AND kind = 'DISPUTE' ORDER BY provider_payment_id, provider_object_id, (state <> 'OPEN') DESC, occurred_at DESC
    ), lines AS (
      SELECT s.*, COALESCE(f.minor, 0) + COALESCE((SELECT sum(d.amount_minor) FROM disputes d WHERE d.provider_payment_id = s.provider_payment_id AND d.state = 'LOST'), 0) AS returned,
        EXISTS (SELECT 1 FROM disputes d WHERE d.provider_payment_id = s.provider_payment_id AND d.state = 'OPEN') AS disputed,
        COALESCE((p.refunded_amount * 100)::bigint, 0) AS recorded
      FROM settled s LEFT JOIN refunds f USING (provider_payment_id) LEFT JOIN public.taxguard_invoice_payments p ON p.id = s.payment_id AND p.tenant_id = s.tenant_id
    ), findings AS (
      SELECT l.*, array_remove(ARRAY[
        CASE WHEN outcome = 'REVIEW_REQUIRED' AND returned < amount_minor THEN 'MONEY_NOT_APPLIED' END,
        CASE WHEN disputed THEN 'DISPUTE_OPEN' END,
        CASE WHEN outcome = 'APPLIED' AND returned > recorded THEN 'REFUND_NOT_RECORDED' END,
        CASE WHEN outcome = 'APPLIED' AND returned < recorded THEN 'REFUND_NOT_CONFIRMED' END], NULL) AS issues FROM lines l
    )
    SELECT jsonb_build_object('payments', count(*), 'openItems', count(*) FILTER (WHERE cardinality(issues) > 0),
      'items', COALESCE(jsonb_agg(jsonb_build_object('invoiceId', invoice_id, 'clientId', client_id, 'providerPaymentId', provider_payment_id, 'paymentId', payment_id,
        'issues', to_jsonb(issues), 'reviewReason', review_reason, 'currency', currency, 'receivedMinor', amount_minor, 'returnedMinor', returned, 'recordedRefundMinor', recorded,
        'occurredAt', occurred_at) ORDER BY occurred_at DESC, id) FILTER (WHERE cardinality(issues) > 0), '[]'::jsonb)) FROM findings);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_pay_reconciliation(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_pay_reconciliation(text,text) TO service_role;
