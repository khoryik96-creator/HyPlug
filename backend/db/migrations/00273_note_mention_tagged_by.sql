-- +goose Up
-- Who tagged each teammate in a note (1.158.1). Since 1.156.0 an owner or
-- admin may edit a note someone else wrote and tag people in it: the bell
-- then says who tagged them, not the note's writer, and "You tagged yourself"
-- only when they did. Older tags (null) were all made by the note's writer.
ALTER TABLE note_mention ADD COLUMN tagged_by text, ADD COLUMN tagged_by_name text;

-- +goose Down
ALTER TABLE note_mention DROP COLUMN tagged_by_name, DROP COLUMN tagged_by;
