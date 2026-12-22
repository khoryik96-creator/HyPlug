-- notes, candidates: a call is kept once, however often it is sent. The
-- call's form names each call it saves (save_key, one for every try of it):
-- sent again under the same name (its answer never came, or the page was
-- reloaded while saving), the note or screening call kept first is answered,
-- never a second one. save_print tells whether what was sent has changed
-- since: a digest, never the words themselves.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE note ADD COLUMN save_key text, ADD COLUMN save_print text;
CREATE UNIQUE INDEX note_save_key ON note (tenant_id, author_id, save_key) WHERE save_key IS NOT NULL;
ALTER TABLE screening_call ADD COLUMN save_key text, ADD COLUMN save_print text;
CREATE UNIQUE INDEX screening_call_save_key ON screening_call (tenant_id, created_by, save_key) WHERE save_key IS NOT NULL;

-- +goose Down
ALTER TABLE screening_call DROP COLUMN save_key, DROP COLUMN save_print;
ALTER TABLE note DROP COLUMN save_key, DROP COLUMN save_print;
