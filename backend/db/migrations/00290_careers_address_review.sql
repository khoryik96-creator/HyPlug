-- Review of 1.181.0-1.182.0 (1.182.1).
-- - A company signing up is never given an address another company had
--   before (its links still find that company): the generator skips them.
-- - A Microsoft sign-in link by address finds the company that has it now
--   before one that had it.
-- - Each person takes back only their own reactions, in the database too.
-- - An email's Message-ID is kept on the copy in a person's mailbox when it is
--   read, so only those who got the email see or add reactions to it.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_unique_careers_slug(p_name text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  base text := left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 50);
  candidate text;
  n integer := 1;
BEGIN
  IF length(base) < 3 THEN
    base := 'company';
  END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM tenant WHERE careers_slug = candidate)
     OR EXISTS (SELECT 1 FROM tenant_former_slug WHERE slug = candidate) LOOP
    n := n + 1;
    candidate := base || '-' || n;
  END LOOP;
  RETURN candidate;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_microsoft_sign_in_tenants(p_slug text)
RETURNS TABLE (tenant_id text, microsoft_tenant_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.microsoft_tenant_id FROM tenant t
  WHERE t.microsoft_sign_in AND (p_slug IS NULL OR t.careers_slug = lower(p_slug)
    OR t.id = (SELECT f.tenant_id FROM tenant_former_slug f WHERE f.slug = lower(p_slug)))
  ORDER BY (p_slug IS NOT NULL AND t.careers_slug = lower(p_slug)) DESC, t.id LIMIT 2
$$;
-- +goose StatementEnd

CREATE POLICY own_reactions_only ON email_reaction AS RESTRICTIVE FOR DELETE
  USING (user_id = app_current_user());

ALTER TABLE email_outlook_message ADD COLUMN message_key text CHECK (length(message_key) BETWEEN 3 AND 500);
CREATE INDEX email_outlook_message_key_idx ON email_outlook_message (tenant_id, user_id, message_key) WHERE message_key IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS email_outlook_message_key_idx;
ALTER TABLE email_outlook_message DROP COLUMN IF EXISTS message_key;
DROP POLICY IF EXISTS own_reactions_only ON email_reaction;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_microsoft_sign_in_tenants(p_slug text)
RETURNS TABLE (tenant_id text, microsoft_tenant_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.microsoft_tenant_id FROM tenant t
  WHERE t.microsoft_sign_in AND (p_slug IS NULL OR t.careers_slug = lower(p_slug)
    OR t.id = (SELECT f.tenant_id FROM tenant_former_slug f WHERE f.slug = lower(p_slug)))
  ORDER BY t.id LIMIT 2
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_unique_careers_slug(p_name text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  base text := left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 50);
  candidate text;
  n integer := 1;
BEGIN
  IF length(base) < 3 THEN
    base := 'company';
  END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM tenant WHERE careers_slug = candidate) LOOP
    n := n + 1;
    candidate := base || '-' || n;
  END LOOP;
  RETURN candidate;
END
$$;
-- +goose StatementEnd
