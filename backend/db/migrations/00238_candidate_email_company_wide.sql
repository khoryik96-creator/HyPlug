-- +goose Up
-- candidates (1.74.0): one candidate per email across the company, whichever
-- of the two (email, alternate email) it is in, and whoever may see them. A
-- recruiter who sees only their own or their team's candidates must not give
-- an alternate email that a candidate they cannot see already has (the unique
-- index covers only email against email). Candidates in the Bin are left out,
-- as by that index: their emails are free until restored, when restoring
-- checks again. SECURITY DEFINER: it looks past the
-- candidate scope, in the current company only, and returns only an id; the
-- app names that candidate only to a user who may see them.
CREATE FUNCTION app_candidate_with_email(p_email text, p_self text) RETURNS TABLE (id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL
      AND (c.email = p_email OR c.alt_email = p_email) AND c.id <> p_self
    ORDER BY (c.email = p_email) DESC, c.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION app_candidate_with_email(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidate_with_email(text, text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_candidate_with_email(text, text);
