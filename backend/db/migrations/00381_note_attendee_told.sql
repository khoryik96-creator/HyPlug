-- +goose Up
-- Who listed each colleague as having joined a client meeting or an internal
-- interview (1.296.0): they are told in their bell, by this name (the
-- meeting's writer, or an owner or admin adding them later), once, at the
-- row's created_at. Empty for everyone listed before: nobody is told of
-- meetings from before this.
ALTER TABLE note_attendee ADD COLUMN added_by text, ADD COLUMN added_by_name text;

-- +goose Down
ALTER TABLE note_attendee DROP COLUMN added_by_name, DROP COLUMN added_by;
