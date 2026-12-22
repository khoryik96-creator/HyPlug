-- aiproviders (1.253.15): a company with no AI in use is switched to the
-- provider it saves a key for, before that key is checked. switched_from is
-- what it used before (the server's own, which has none, or off) until the
-- provider has answered: a check that finds the key refused switches it back;
-- a check that passes, an AI job answered, or the company choosing for
-- itself clears it. check_id is the
-- check asked last (its job's checkId): an older one still running, of a
-- model corrected since, changes nothing when it comes back.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE ai_provider_choice ADD COLUMN switched_from text CHECK (switched_from IN ('server', 'off'));
ALTER TABLE ai_provider ADD COLUMN check_id text;

-- +goose Down
ALTER TABLE ai_provider DROP COLUMN check_id;
ALTER TABLE ai_provider_choice DROP COLUMN switched_from;
