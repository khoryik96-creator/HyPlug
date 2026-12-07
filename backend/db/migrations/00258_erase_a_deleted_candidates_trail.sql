-- A candidate deleted for good (from the Bin) leaves no personal details in
-- the audit log: every entry about them or their applications, and every
-- other entry that names their email, phone or full name, keeps who did what
-- and when, but its details become {"erased": true}. The audit log is
-- append-only for the app (00257), so only this function may do it, only
-- in the caller's company, and only for a candidate in the Bin (its purge
-- deletes them in the same transaction). It returns the details it looked
-- for, so the webhook records can be cleared of them too.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app_erase_candidate_trail(p_candidate text) RETURNS text[]
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant text := app_current_tenant();
  v_ids text[];
  v_values text[];
BEGIN
  SELECT array_remove(ARRAY[c.email, c.alt_email, c.phone, c.alt_phone,
           CASE WHEN c.first_name <> '' AND c.last_name <> '' THEN btrim(c.first_name || ' ' || c.last_name) END], NULL)
    INTO v_values
    FROM candidate c
   WHERE c.tenant_id = v_tenant AND c.id = p_candidate AND c.binned_at IS NOT NULL;
  IF v_tenant IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'only a candidate in the Bin, about to be deleted for good' USING ERRCODE = '42501';
  END IF;
  -- Too short to name only them (a stray two-letter value matches anything).
  v_values := ARRAY(SELECT v FROM unnest(v_values) AS v WHERE length(v) >= 6);
  v_ids := p_candidate || ARRAY(SELECT a.id FROM application a WHERE a.tenant_id = v_tenant AND a.candidate_id = p_candidate);
  UPDATE audit_log l SET changes = '{"erased": true}'::jsonb
   WHERE l.tenant_id = v_tenant AND l.changes <> '{"erased": true}'::jsonb
     AND (l.entity_id = ANY (v_ids)
          OR EXISTS (SELECT 1 FROM unnest(v_values || v_ids) AS v WHERE strpos(lower(l.changes::text), lower(v)) > 0));
  RETURN v_values || v_ids;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_erase_candidate_trail(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_erase_candidate_trail(text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_erase_candidate_trail(text);
