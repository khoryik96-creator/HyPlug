-- user_preference.cv_format: how each person last formatted a CV CV Studio's
-- way (alignment, AI summary on or off, its length and focus), the start for
-- their next one on any computer: {"alignment": "justify", "summary": true,
-- "summaryLength": "detailed", "summaryFocus": "technology"}. NULL until they
-- format one. user_preference already has row-level security (each person
-- their own row). Committed migrations are never edited (CI enforces this):
-- add a new file.

-- +goose Up
-- Its values are bounded by the API contract (CvFormatChoices).
ALTER TABLE user_preference ADD COLUMN cv_format jsonb
  CHECK (jsonb_typeof(cv_format) = 'object');

-- +goose Down
ALTER TABLE user_preference DROP COLUMN IF EXISTS cv_format;
