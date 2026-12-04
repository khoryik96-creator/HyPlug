-- candidates: a screening call whose note an owner or admin deleted is no
-- longer counted (dashboard, reports, the candidate's calls) but is kept, so
-- its salary snapshot and the date the salary follows stay (1.127.1). A call
-- saved with only its whole recording names that note, so deleting it stops
-- the call counting too.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE screening_call
  ADD COLUMN transcript_note_id text,
  ADD COLUMN removed_at timestamptz;

-- +goose Down
ALTER TABLE screening_call DROP COLUMN removed_at, DROP COLUMN transcript_note_id;
