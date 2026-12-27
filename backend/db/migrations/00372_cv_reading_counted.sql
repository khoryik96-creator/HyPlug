-- +goose Up
-- document_reading: what the last reading of a CV became for its candidate's
-- profile (1.280.1), so one that did not count is read again once it may, and
-- one that did never is: that would undo what a person corrected since.
-- counted: the profile was brought up to date from it; older: it was not their
-- newest; held: it came for someone merged into them; hidden: they were in the
-- Bin. NULL: not known (read before this), or the profile's rules refused it.
ALTER TABLE document_reading ADD COLUMN profile_use text CHECK (profile_use IN ('counted', 'older', 'held', 'hidden'));

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS profile_use;
