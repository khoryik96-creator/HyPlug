-- +goose Up
-- document_reading: what a CV's reading became for its candidate's profile
-- (1.280.1), so one that did not count is read again once it may, and one that
-- did never overwrites what a person corrected since. counted: the profile was
-- brought up to date from it, now or by a reading before; refill: it was, and
-- the next reading only fills what is empty (an undone merge emptied some);
-- older: it was not their newest; held: it came for someone merged into them;
-- hidden: they were in the Bin. NULL: not known (read before this), or the
-- profile's rules refused it.
ALTER TABLE document_reading ADD COLUMN profile_use text CHECK (profile_use IN ('counted', 'refill', 'older', 'held', 'hidden'));

-- +goose Down
ALTER TABLE document_reading DROP COLUMN IF EXISTS profile_use;
