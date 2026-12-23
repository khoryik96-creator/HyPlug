-- Formatted CVs made before 1.254.11 that showed the candidate's phone, email
-- or a profile link (cvformats module). cv_contact_leak: which CV, what kind
-- of detail (never the detail), whether HyPlug laid it out again without it
-- or a person has to, and where it had gone out from HyPlug as looked up
-- then: [{"how": "link", "at": ..., "to": the client, "openedAt": ..., "by": user}].
--   made_by: whose CV it is, who sees it on their list.
--   status asked: the recruiter had asked for the contact details to be on it
--   (never on the list).
--   cleaning_since: studio_cv.draft_since of the laying out HyPlug asked for,
--   to tell it from an edit of a person's.
--   document_id has no key: the row stays when the CV is replaced or deleted.
-- Each company's formatted CVs are looked through once, by itself, from ten
-- minutes after the update (when the new AI worker is up): cv.contact_check.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE cv_contact_leak (
  tenant_id         text NOT NULL REFERENCES tenant (id),
  document_id       text NOT NULL,
  candidate_id      text NOT NULL,
  made_by           text NOT NULL,
  file_name         text NOT NULL CHECK (length(file_name) <= 255),
  kinds             text[] NOT NULL CHECK (kinds <@ ARRAY['phone', 'email', 'linkedin', 'messaging', 'personal']),
  status            text NOT NULL CHECK (status IN ('asked', 'cleaning', 'cleaned', 'by_hand')),
  cleaning_since    timestamptz,
  clean_document_id text,
  sent              jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(sent) = 'array'),
  found_at          timestamptz NOT NULL DEFAULT now(),
  cleaned_at        timestamptz,
  done_at           timestamptz,
  done_by           text,
  PRIMARY KEY (tenant_id, document_id),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX cv_contact_leak_candidate_idx ON cv_contact_leak (tenant_id, candidate_id);
ALTER TABLE cv_contact_leak ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cv_contact_leak
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON cv_contact_leak AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

INSERT INTO cv_contact_leak (tenant_id, document_id, candidate_id, made_by, file_name, kinds, status)
SELECT d.tenant_id, d.id, d.candidate_id, d.created_by, d.file_name, '{}', 'asked'
FROM document d
WHERE d.source = 'formatted' AND EXISTS (
  SELECT 1 FROM audit_log l
  WHERE l.tenant_id = d.tenant_id AND l.action = 'cv.formatted' AND l.changes->>'documentId' = d.id AND l.changes->>'showContact' = 'true');

INSERT INTO job (tenant_id, queue, kind, payload, priority, run_after)
SELECT DISTINCT d.tenant_id, 'core', 'cv.contact_check', '{"after": ""}'::jsonb, 9, now() + interval '10 minutes'
FROM document d WHERE d.source = 'formatted';

-- +goose Down
DELETE FROM job WHERE kind IN ('cv.contact_check', 'cv.find_contacts', 'cv.contacts_found');
DROP TABLE IF EXISTS cv_contact_leak;
