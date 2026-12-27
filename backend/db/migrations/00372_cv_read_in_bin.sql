-- +goose Up
-- document_reading.missed: the CV was read while its candidate was in the Bin,
-- so what it says is still to be used for their profile, once they are back
-- (1.280.1).
ALTER TABLE document_reading ADD COLUMN missed boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS missed;
