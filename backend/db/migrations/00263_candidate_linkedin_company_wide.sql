-- +goose Up
-- intake (1.150.0): a LinkedIn profile imported (from the companion's side
-- panel, or a pasted link) is a duplicate of the candidate who already has
-- that profile, across the company and whoever may see them, as one email is
-- one candidate (00238): a recruiter who sees only their own candidates must
-- not add a colleague's candidate a second time. Matched as
-- CandidateIDsByLinkedin matches (00242, 00243): the address whole (case and
-- a last slash aside), or the person's part of a linkedin.com/in/ address.
-- Candidates in the Bin are left out. SECURITY DEFINER: it looks past the
-- candidate scope, in the current company only, and returns only an id; the
-- app names that candidate only to a user who may see them.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE FUNCTION app_candidate_with_linkedin(p_url text) RETURNS TABLE (id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL AND c.linkedin_url IS NOT NULL
      AND (lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(p_url, '/'))
           OR app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_url))
    ORDER BY c.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION app_candidate_with_linkedin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidate_with_linkedin(text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_candidate_with_linkedin(text);
