-- calendars: an event shown as free (1.253.11). A reminder Bola puts on the
-- calendar for a whole day must not make the recruiter look busy: a free
-- event takes no booking slot, is no interview clash and is written to
-- Outlook as Free.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE calendar_event ADD COLUMN free boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE calendar_event DROP COLUMN free;
