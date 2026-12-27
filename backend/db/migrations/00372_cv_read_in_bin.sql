-- +goose Up
-- document_reading (1.280.1). missed: the CV was read while its candidate was
-- in the Bin, so what it says is still to be used for their profile, once they
-- are back. first_read_at: when it was first read (updated_at moves each time):
-- used later than that, it leaves a work history a person changed since alone.
ALTER TABLE document_reading ADD COLUMN missed boolean NOT NULL DEFAULT false, ADD COLUMN first_read_at timestamptz;
UPDATE document_reading SET first_read_at = updated_at;
ALTER TABLE document_reading ALTER COLUMN first_read_at SET DEFAULT now(), ALTER COLUMN first_read_at SET NOT NULL;

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS missed, DROP COLUMN IF EXISTS first_read_at;
