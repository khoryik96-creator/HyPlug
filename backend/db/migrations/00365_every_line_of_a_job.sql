-- +goose Up
-- meaning, matching (1.274.0): every line a job's description lists is read
-- (up to forty), not only its first twelve: most ads list the duties first
-- and what the person must have after them. A job is read again when it is
-- next looked at.
ALTER TABLE meaning_query_need DROP CONSTRAINT meaning_query_need_ordinal_check;
ALTER TABLE meaning_query_need ADD CONSTRAINT meaning_query_need_ordinal_check CHECK (ordinal BETWEEN 0 AND 39);

-- Learned again within the hour, with how much of those lines each CV says.
UPDATE match_learning SET due_at = now();

-- +goose Down
DELETE FROM meaning_query_need WHERE ordinal > 11;
ALTER TABLE meaning_query_need DROP CONSTRAINT meaning_query_need_ordinal_check;
ALTER TABLE meaning_query_need ADD CONSTRAINT meaning_query_need_ordinal_check CHECK (ordinal BETWEEN 0 AND 11);
