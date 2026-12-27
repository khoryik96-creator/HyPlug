-- +goose Up
-- matching (1.275.0): the first time the AI reads a version of a job's text
-- it also lists what tells a fit for the job apart ("month-end closing",
-- "SAP FICO", "ACCA"), and every CV is then compared with that list at no AI
-- use. Kept with the answer it came in, with which version of the job's text
-- (its title, description and ad) the AI read for it.
ALTER TABLE talent_search ADD COLUMN job_hash text CHECK (length(job_hash) <= 64);
ALTER TABLE talent_search ADD COLUMN key_requirements text[] NOT NULL DEFAULT '{}' CHECK (cardinality(key_requirements) <= 12);

-- meaning: a list of things to look for, each line of it read by itself.
ALTER TABLE meaning_query ADD COLUMN each_line boolean NOT NULL DEFAULT false;

-- Learned again within the hour: how much such a list counts too.
UPDATE match_learning SET due_at = now();

-- +goose Down
ALTER TABLE meaning_query DROP COLUMN IF EXISTS each_line;
ALTER TABLE talent_search DROP COLUMN IF EXISTS key_requirements;
ALTER TABLE talent_search DROP COLUMN IF EXISTS job_hash;
