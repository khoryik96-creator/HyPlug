-- +goose Up
-- document_reading: what a CV's reading became for its candidate's profile
-- (1.280.1). counted: what of their history was last taken from it (work,
-- education), counted_for the candidate, and counted_sha256 the fingerprint of
-- the details it was taken from (document.parsed_profile): the same ones used
-- again do not overwrite it, as a person may have corrected it since. missed:
-- they were read while the candidate was in the Bin, and are used once they
-- are back.
--
-- Read before this: the CV the log names last for a candidate, as the one that
-- changed their history.
ALTER TABLE document_reading
  ADD COLUMN counted text[] NOT NULL DEFAULT '{}' CHECK (counted <@ ARRAY['work', 'education']),
  ADD COLUMN counted_for text,
  ADD COLUMN counted_sha256 text CHECK (counted_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN missed boolean NOT NULL DEFAULT false;

UPDATE document_reading r SET counted = '{work,education}', counted_for = d.candidate_id,
  counted_sha256 = encode(sha256(convert_to(d.parsed_profile::text, 'UTF8')), 'hex')
FROM document d JOIN (
  SELECT DISTINCT ON (a.tenant_id, a.entity_id) a.tenant_id, a.entity_id, a.changes ->> 'documentId' AS document_id
  FROM audit_log a WHERE a.entity_type = 'candidate' AND a.action = 'candidate.updated_from_cv' AND a.changes ? 'workHistory'
  ORDER BY a.tenant_id, a.entity_id, a.created_at DESC, a.id DESC
) last ON last.tenant_id = d.tenant_id AND last.document_id = d.id AND last.entity_id = d.candidate_id
WHERE r.document_id = d.id AND d.parsed_profile IS NOT NULL;
CREATE INDEX document_reading_counted_idx ON document_reading (tenant_id, counted_for) WHERE counted_for IS NOT NULL;

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS counted, DROP COLUMN IF EXISTS counted_for,
  DROP COLUMN IF EXISTS counted_sha256, DROP COLUMN IF EXISTS missed;
