-- +goose Up
-- A candidate found by the person their LinkedIn address is about
-- (linkedin.com/in/<them>), whatever follows it ("/en", "/details/…") or
-- comes before it (a country's subdomain, http): the pasted-link import looks
-- for them first, and an address read from a CV is often written so. Other
-- addresses (lnkd.in) are still compared whole (00242).
-- Committed migrations are never edited (CI enforces this): add a new file.
-- +goose StatementBegin
CREATE FUNCTION app_linkedin_profile(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(substring(value FROM '(?i)(?:^|[/.])linkedin\.com/in/([^/?#[:space:]]+)'))
$$;
-- +goose StatementEnd

CREATE INDEX candidate_linkedin_profile_idx ON candidate (tenant_id, app_linkedin_profile(linkedin_url)) WHERE linkedin_url IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS candidate_linkedin_profile_idx;
DROP FUNCTION IF EXISTS app_linkedin_profile(text);
