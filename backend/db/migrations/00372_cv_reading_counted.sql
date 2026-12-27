-- +goose Up
-- document_reading: what a CV's reading became for its candidate's profile
-- (1.280.1). counted_sha256: the details that last brought it up to date (the
-- fingerprint of document.parsed_profile), so the same ones used again
-- overwrite no work history a person corrected since. missed: they were read
-- while the candidate was in the Bin, and are used once they are back.
ALTER TABLE document_reading
  ADD COLUMN counted_sha256 text CHECK (counted_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN missed boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS counted_sha256, DROP COLUMN IF EXISTS missed;
