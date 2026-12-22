-- calendars: the placeholders of reminders Bola sets (1.253.11).
--
-- offer_key: the offer the event was made for (the answer and its place in
-- it), so one press never puts two on the calendar, however often it is asked.
-- An event no longer on the calendar gives its key up when it is asked again.
--
-- note_id: the note (on a candidate) that reminds of it. Deleting the note,
-- on its own or with the candidate for good, takes the event away.
--
-- forgotten: that happened. The row keeps nothing about anyone, only what is
-- needed to delete its copy in Outlook (also one whose answer was lost).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE calendar_event
  ADD COLUMN offer_key text,
  ADD COLUMN note_id text,
  ADD COLUMN forgotten boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX calendar_event_offer ON calendar_event (tenant_id, user_id, offer_key) WHERE offer_key IS NOT NULL;
CREATE INDEX calendar_event_note ON calendar_event (tenant_id, note_id) WHERE note_id IS NOT NULL;

-- +goose Down
DROP INDEX calendar_event_note;
DROP INDEX calendar_event_offer;
ALTER TABLE calendar_event DROP COLUMN forgotten, DROP COLUMN note_id, DROP COLUMN offer_key;
