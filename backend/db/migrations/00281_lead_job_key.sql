-- leads module (1.170.0): one job however many sites post it, and the signals
-- that a company is hiring. company_key is the company's name in any case,
-- spacing or punctuation, without its legal words ("Maju Foods" on LinkedIn is
-- "Maju Foods Sdn Bhd" on JobStreet); job_key is it with the job title. Null
-- without a name. Job leads lists one lead per open job (the others are its
-- copies: "Also on JobStreet"), and says when a job was posted again after an
-- earlier ad closed, and how many roles a company has open.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION lead_company_key(company text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT nullif(btrim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(company, '')), '[^[:alnum:]]+', ' ', 'g'),
    '\m(sdn|bhd|berhad|pte|pvt|ltd|limited|inc|plc|llc|corp|corporation|co|company|the|pt|tbk|gmbh)\M', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;
CREATE FUNCTION lead_job_key(company text, title text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  -- public.: a restore runs with no schema search path, so a function this one calls is named in full.
  SELECT public.lead_company_key(company) || '|' ||
    nullif(btrim(regexp_replace(regexp_replace(lower(coalesce(title, '')), '[^[:alnum:]]+', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;
-- +goose StatementEnd
ALTER TABLE job_lead ADD COLUMN company_key text GENERATED ALWAYS AS (lead_company_key(company_name)) STORED;
ALTER TABLE job_lead ADD COLUMN job_key text GENERATED ALWAYS AS (lead_job_key(company_name, title)) STORED;
CREATE INDEX job_lead_job_key_idx ON job_lead (tenant_id, job_key) WHERE job_key IS NOT NULL;
CREATE INDEX job_lead_company_key_idx ON job_lead (tenant_id, company_key) WHERE company_key IS NOT NULL;

-- +goose Down
DROP INDEX job_lead_company_key_idx;
DROP INDEX job_lead_job_key_idx;
ALTER TABLE job_lead DROP COLUMN job_key;
ALTER TABLE job_lead DROP COLUMN company_key;
DROP FUNCTION lead_job_key(text, text);
DROP FUNCTION lead_company_key(text);
