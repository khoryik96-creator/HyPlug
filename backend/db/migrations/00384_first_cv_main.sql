-- documents module (1.303.0): the first CV of a profile is its main CV by
-- itself. main_auto says the mark was set by HyPlug, not by a person: it gives
-- way where a person's choice would stay (main_cv.go). It keeps its value when
-- the mark goes, for a merge that is undone.
-- The profiles there are already get the same where there is nothing to
-- choose: their only CV (of the candidate's own, in use) becomes the main one,
-- unless a formatted CV is. A profile with several and no main CV stays as it
-- is: its newest is opened, until a person makes one the main CV. Nothing else
-- of a CV changes, its updated_at neither.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE document ADD COLUMN main_auto boolean NOT NULL DEFAULT false;
UPDATE document d SET is_main = true, main_auto = true
FROM (
  SELECT tenant_id, candidate_id, min(id) AS id
  FROM document
  WHERE binned_at IS NULL AND source NOT IN ('formatted', 'reference')
  GROUP BY tenant_id, candidate_id
  HAVING count(*) = 1
) only_one
WHERE d.id = only_one.id
  AND NOT EXISTS (SELECT 1 FROM document m WHERE m.tenant_id = d.tenant_id AND m.candidate_id = d.candidate_id AND m.is_main);

-- +goose Down
UPDATE document SET is_main = false WHERE main_auto;
ALTER TABLE document DROP COLUMN main_auto;
