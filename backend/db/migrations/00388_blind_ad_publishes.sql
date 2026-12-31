-- jobs: once the AI has written an ad's blind version, the ad goes on the
-- careers page by itself. Whether it does is kept with the AI's run: chosen
-- when the ad is written or its rewrite asked for; and why it did not, if
-- something stood in the way. Runs from before do not.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE job_ad_blind_rewrite ADD COLUMN publish boolean NOT NULL DEFAULT false, ADD COLUMN publish_problem text;

-- +goose Down
ALTER TABLE job_ad_blind_rewrite DROP COLUMN IF EXISTS publish_problem, DROP COLUMN IF EXISTS publish;
