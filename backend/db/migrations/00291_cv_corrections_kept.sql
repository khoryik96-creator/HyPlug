-- Re-reading a CV never undoes a person's fix, and never pays the AI twice
-- for the same text (1.183.0).
--
-- candidates: who set a candidate's current title, current company,
-- industry, location, phone and name: a person (on the profile, a screening
-- call) or a CV. A CV fills an empty field or replaces what a CV set, never
-- what a person set: it keeps what it says as a suggestion instead
-- ("CV says X · you set Y"), until someone keeps theirs (not suggested
-- again while a CV says the same) or uses the CV's.
-- No row means the CV's (values a candidate was added with, as before).
-- Fields set before this count as the CV's unless the audit log shows a
-- person changed them last (the profile, or a screening call) and the value
-- is still theirs.
--
-- documents: what each CV's details were last read from: its text's
-- fingerprint, the reader that read it, and the AI's answers for that text,
-- so reading the same text again asks the AI nothing new.
--
-- matching: a fit score keeps its CV text's fingerprint (as it keeps the
-- job's), so the same CV read again is not scored again.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE candidate_field_source (
  tenant_id       text NOT NULL,
  candidate_id    text NOT NULL,
  field           text NOT NULL CHECK (field IN ('currentTitle', 'currentCompany', 'industry', 'location', 'phone', 'firstName', 'lastName')),
  source          text NOT NULL CHECK (source IN ('person', 'cv')),
  cv_value        text CHECK (length(cv_value) BETWEEN 1 AND 300),
  cv_document_id  text,
  suggested_at    timestamptz,
  -- What a CV said that the person kept theirs against ("Keep mine"): not
  -- suggested again while a CV says the same.
  declined_value  text CHECK (length(declined_value) BETWEEN 1 AND 300),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (candidate_id, field),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE,
  -- A suggestion only stands against a person's value, and says which CV.
  CONSTRAINT candidate_field_source_suggestion CHECK (
    (cv_value IS NULL AND cv_document_id IS NULL AND suggested_at IS NULL)
    OR (source = 'person' AND cv_value IS NOT NULL AND cv_document_id IS NOT NULL AND suggested_at IS NOT NULL)
  ),
  CONSTRAINT candidate_field_source_declined CHECK (declined_value IS NULL OR source = 'person')
);
CREATE INDEX candidate_field_source_tenant_idx ON candidate_field_source (tenant_id, candidate_id);
ALTER TABLE candidate_field_source ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON candidate_field_source
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

INSERT INTO candidate_field_source (tenant_id, candidate_id, field, source)
SELECT c.tenant_id, c.id, f.field, 'person'
FROM candidate c
CROSS JOIN LATERAL (VALUES
  ('currentTitle', c.current_title), ('currentCompany', c.current_company), ('industry', c.industry),
  ('location', c.location), ('phone', c.phone), ('firstName', c.first_name), ('lastName', c.last_name)
) AS f(field, value)
JOIN LATERAL (
  SELECT a.action, a.actor_id, a.changes -> f.field ->> 'to' AS set_to
  FROM audit_log a
  WHERE a.tenant_id = c.tenant_id AND a.entity_type = 'candidate' AND a.entity_id = c.id
    AND a.action IN ('candidate.updated', 'candidate.updated_from_cv', 'candidate.filled_from_cv')
    AND a.changes ? f.field
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1
) AS last ON true
WHERE last.action = 'candidate.updated' AND last.actor_id LIKE 'usr\_%'
  AND last.set_to IS NOT DISTINCT FROM f.value;

CREATE TABLE document_reading (
  document_id  text PRIMARY KEY REFERENCES document (id) ON DELETE CASCADE,
  tenant_id    text NOT NULL REFERENCES tenant (id),
  text_sha256  text NOT NULL CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  reader       text NOT NULL CHECK (length(reader) BETWEEN 1 AND 100),
  ai_answers   jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ai_answers) = 'array'),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX document_reading_tenant_idx ON document_reading (tenant_id);
ALTER TABLE document_reading ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON document_reading
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE job_match ADD COLUMN cv_hash text CHECK (cv_hash ~ '^[0-9a-f]{64}$');

-- +goose Down
ALTER TABLE job_match DROP COLUMN IF EXISTS cv_hash;
DROP TABLE IF EXISTS document_reading;
DROP TABLE IF EXISTS candidate_field_source;
