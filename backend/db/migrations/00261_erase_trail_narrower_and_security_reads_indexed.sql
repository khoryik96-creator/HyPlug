-- Two fixes from the review of 1.140.0.
--
-- The security notices (bell, morning email) read a week of the audit log by
-- action at every bell poll: an index by action makes that a short read
-- instead of a scan of the week.
--
-- A candidate deleted for good (00258) was looked for by full name in every
-- entry of the company: someone else of the same name lost their history,
-- and each purge read the whole log. Now: every entry about them or their
-- applications, whenever made, and every entry that names their email,
-- phone or one of those ids made since a month before they (or a duplicate
-- merged into them) first appear; their name only goes with those entries. It returns
-- what it looked for (emails, phones, ids), for the webhook records.

-- +goose Up
CREATE INDEX audit_log_action_time_idx ON audit_log (tenant_id, action, created_at DESC, id DESC);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_erase_candidate_trail(p_candidate text) RETURNS text[]
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant text := app_current_tenant();
  v_ids text[];
  v_values text[];
  v_since timestamptz;
BEGIN
  SELECT array_remove(ARRAY[c.email, c.alt_email, c.phone, c.alt_phone], NULL), c.created_at
    INTO v_values, v_since
    FROM candidate c
   WHERE c.tenant_id = v_tenant AND c.id = p_candidate AND c.binned_at IS NOT NULL;
  IF v_tenant IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'only a candidate in the Bin, about to be deleted for good' USING ERRCODE = '42501';
  END IF;
  -- Too short to name only them (a stray two-letter value matches anything).
  v_values := ARRAY(SELECT v FROM unnest(v_values) AS v WHERE length(v) >= 6);
  v_ids := p_candidate || ARRAY(SELECT a.id FROM application a WHERE a.tenant_id = v_tenant AND a.candidate_id = p_candidate);
  -- Their first entry can be older than their record (a duplicate merged into them).
  v_since := least(v_since, (SELECT min(l.created_at) FROM audit_log l
                              WHERE l.tenant_id = v_tenant AND l.entity_type = 'candidate' AND l.entity_id = p_candidate))
             - interval '30 days';
  UPDATE audit_log l SET changes = '{"erased": true}'::jsonb
   WHERE l.tenant_id = v_tenant AND l.changes <> '{"erased": true}'::jsonb
     AND (l.entity_id = ANY (v_ids)
          OR (l.created_at >= v_since
              AND EXISTS (SELECT 1 FROM unnest(v_values || v_ids) AS v WHERE strpos(lower(l.changes::text), lower(v)) > 0)));
  RETURN v_values || v_ids;
END
$$;
-- +goose StatementEnd

-- +goose Down
DROP INDEX IF EXISTS audit_log_action_time_idx;
