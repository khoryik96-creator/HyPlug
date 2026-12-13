-- assistant_answer: Catch me up (1.189.0), a record's recent history in four
-- short parts (where things stand, who we are waiting on, risks, the next
-- step), in place of the assistant's summary. read is what it read, in
-- words ("6 notes, 2 calls, 1 interview, 4 stage moves"): counts only.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_kind_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_kind_check
  CHECK (kind IN ('summary', 'red_flags', 'fit', 'question', 'market_map', 'catch_up'));
ALTER TABLE assistant_answer ADD COLUMN read text CHECK (length(read) <= 300);

-- +goose Down
DELETE FROM assistant_answer WHERE kind = 'catch_up';
ALTER TABLE assistant_answer DROP COLUMN read;
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_kind_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_kind_check
  CHECK (kind IN ('summary', 'red_flags', 'fit', 'question', 'market_map'));
