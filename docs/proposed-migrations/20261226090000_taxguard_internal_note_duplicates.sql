-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261018100000 (practice client scope) and 20261012260000 (case workflow).
-- An internal note that was sent again, because its answer was lost, was stored twice. The server now gives each note its
-- number, derived from the key of the request, so the primary key (tenant, client, note) admits one copy. A repeated
-- request gives the first result again and writes no second audit entry; another text under the same number is refused.
-- No table changes. The versions without a number are removed, so that no unprotected way stays open.
DROP FUNCTION IF EXISTS public.taxguard_practice_add_note(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_case_add_note(text, text, text, text);

-- Current definition: 20261018100000. Added: p_note.
CREATE OR REPLACE FUNCTION public.taxguard_practice_add_note(p_tenant text, p_client text, p_actor text, p_engagement text, p_body text, p_note uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; eng text := NULLIF(p_engagement, ''); content text; added integer;
BEGIN
  r := public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false, false);
  IF NOT public.taxguard_staff_record_scope(p_tenant, p_client, p_actor, r, eng, NULL) THEN RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF p_note IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  content := public.taxguard_practice_text(p_body, 1, 4000, 'NOTE_INVALID');
  BEGIN
    INSERT INTO public.taxguard_engagement_notes(tenant_id, client_id, note_id, engagement_id, body, author_uid, author_role)
      VALUES (p_tenant, p_client, p_note, eng, content, p_actor, r) ON CONFLICT (tenant_id, client_id, note_id) DO NOTHING;
    GET DIAGNOSTICS added = ROW_COUNT;
  EXCEPTION WHEN foreign_key_violation THEN RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END;
  IF added = 0 THEN
    PERFORM 1 FROM public.taxguard_engagement_notes WHERE tenant_id = p_tenant AND client_id = p_client AND note_id = p_note
      AND author_uid = p_actor AND body = content AND engagement_id IS NOT DISTINCT FROM eng AND case_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRACTICE_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    RETURN jsonb_build_object('noteId', p_note, 'created', false);
  END IF;
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, r, 'PRACTICE_NOTE_ADDED', jsonb_build_object('noteId', p_note, 'engagementId', eng));
  RETURN jsonb_build_object('noteId', p_note, 'created', true);
END $$;

-- Current definition: 20261012260000. Added: p_note.
CREATE OR REPLACE FUNCTION public.taxguard_case_add_note(p_tenant text, p_case text, p_actor text, p_body text, p_note uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; content text; added integer;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_note IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  content := public.taxguard_practice_text(p_body, 1, 4000, 'NOTE_INVALID');
  INSERT INTO public.taxguard_engagement_notes(tenant_id, client_id, note_id, engagement_id, case_id, body, author_uid, author_role)
    VALUES (p_tenant, (a.c).client_id, p_note, (a.c).engagement_id, p_case, content, p_actor, a.actor_role) ON CONFLICT (tenant_id, client_id, note_id) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  IF added = 0 THEN
    PERFORM 1 FROM public.taxguard_engagement_notes WHERE tenant_id = p_tenant AND client_id = (a.c).client_id AND note_id = p_note
      AND author_uid = p_actor AND body = content AND case_id = p_case;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRACTICE_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    RETURN jsonb_build_object('noteId', p_note, 'created', false);
  END IF;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_NOTE_ADDED', jsonb_build_object('noteId', p_note));
  RETURN jsonb_build_object('noteId', p_note, 'created', true);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_practice_add_note(text, text, text, text, text, uuid), public.taxguard_case_add_note(text, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_practice_add_note(text, text, text, text, text, uuid), public.taxguard_case_add_note(text, text, text, text, uuid) TO service_role;
