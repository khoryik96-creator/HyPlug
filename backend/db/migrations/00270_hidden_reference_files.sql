-- +goose Up
-- A copy of a candidate's data (privacy) says how many reference files it
-- leaves out because the person making it may not read sensitive notes (the
-- database hides those files from them, 00269), as it does for sensitive
-- notes: the copy never looks complete when it is not. SECURITY DEFINER: it
-- counts past the policy but returns only a number, for the current tenant.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE FUNCTION app_hidden_reference_files(p_candidate_id text) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT count(*)::integer FROM document
    WHERE tenant_id = app_current_tenant() AND candidate_id = p_candidate_id AND source = 'reference'
      AND binned_at IS NULL AND NOT app_has_permission('notes.sensitive:read')
$$;
REVOKE ALL ON FUNCTION app_hidden_reference_files(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_hidden_reference_files(text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_hidden_reference_files(text);
