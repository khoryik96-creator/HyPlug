-- +goose Up
-- A candidate profile keeps at most 8 files: CVs, formatted CVs and reference
-- files together (1.161.0). The count takes in the reference files the person
-- adding a file may not see (the database hides those from them, 00270), so
-- the cap holds whoever adds. SECURITY DEFINER: it counts past the policy but
-- returns only a number, for the current tenant.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE FUNCTION app_candidate_file_count(p_candidate_id text) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT count(*)::integer FROM document
    WHERE tenant_id = app_current_tenant() AND candidate_id = p_candidate_id AND binned_at IS NULL
$$;
REVOKE ALL ON FUNCTION app_candidate_file_count(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidate_file_count(text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_candidate_file_count(text);
