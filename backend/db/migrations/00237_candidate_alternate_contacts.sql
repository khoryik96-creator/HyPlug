-- +goose Up
-- candidates (1.74.0): a second phone number and a second email for a
-- candidate (alternate, secondary), as the first: the phone in international
-- (E.164) form, the email lower case. One candidate per email, whichever of
-- the two it is in (the application checks both). Found by search and the
-- home search like the first ones, so the alternate email is in search_text
-- and both phones are indexed for whole-number lookups.
ALTER TABLE candidate
  ADD COLUMN alt_email text CHECK (alt_email = lower(alt_email) AND length(alt_email) <= 254),
  ADD COLUMN alt_phone text CHECK (alt_phone ~ '^\+[1-9][0-9]{6,14}$');
CREATE INDEX candidate_tenant_alt_email_idx ON candidate (tenant_id, alt_email) WHERE alt_email IS NOT NULL;
CREATE INDEX candidate_tenant_alt_phone_idx ON candidate (tenant_id, alt_phone) WHERE alt_phone IS NOT NULL;

ALTER TABLE candidate DROP COLUMN search_text;
ALTER TABLE candidate
  ADD COLUMN search_text text GENERATED ALWAYS AS (
    app_normalize_text(first_name || ' ' || last_name || ' ' || coalesce(email, '') || ' ' || coalesce(alt_email, '') || ' '
      || coalesce(current_title, '') || ' ' || coalesce(current_company, ''))
  ) STORED;
CREATE INDEX candidate_search_trgm_idx ON candidate USING gin (search_text gin_trgm_ops);

-- +goose Down
ALTER TABLE candidate DROP COLUMN search_text;
ALTER TABLE candidate
  ADD COLUMN search_text text GENERATED ALWAYS AS (
    app_normalize_text(first_name || ' ' || last_name || ' ' || coalesce(email, '') || ' '
      || coalesce(current_title, '') || ' ' || coalesce(current_company, ''))
  ) STORED;
CREATE INDEX candidate_search_trgm_idx ON candidate USING gin (search_text gin_trgm_ops);
DROP INDEX candidate_tenant_alt_phone_idx;
DROP INDEX candidate_tenant_alt_email_idx;
ALTER TABLE candidate DROP COLUMN alt_phone, DROP COLUMN alt_email;
