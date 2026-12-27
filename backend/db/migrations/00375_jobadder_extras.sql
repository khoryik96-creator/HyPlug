-- jobadder_person.extras_at: when the candidate they were brought in as was
-- given what else JobAdder says of them that HyPlug has a place for (their work
-- status, IT skills and salary with its currency). Bring into HyPlug gives it
-- with the rest; someone brought in before it did has none yet (NULL), and is
-- given theirs once, by the next import (bring_later.go).
-- jobadder_person already has row-level security.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_person ADD COLUMN extras_at timestamptz;

-- +goose Down
ALTER TABLE jobadder_person DROP COLUMN IF EXISTS extras_at;
