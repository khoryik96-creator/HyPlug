-- aiproviders (1.253.2): a company with no AI in use is switched to the
-- provider it saves a key for, before that key is checked. switched_from is
-- what it used before (the server's own, which has none, or off) while the
-- switch waits on the check: a check that fails switches it back, one that
-- passes (or the company choosing for itself) clears it.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE ai_provider_choice ADD COLUMN switched_from text CHECK (switched_from IN ('server', 'off'));

-- +goose Down
ALTER TABLE ai_provider_choice DROP COLUMN switched_from;
