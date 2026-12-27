-- Bola beside the CV editor (1.268.0): a question may hold a part of a CV
-- pasted into it, to rewrite or shorten: up to 4,000 characters, was 1,000.

-- +goose Up
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_question_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_question_check CHECK (length(question) <= 4000);

-- +goose Down
UPDATE assistant_answer SET question = left(question, 1000) WHERE length(question) > 1000;
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_question_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_question_check CHECK (length(question) <= 1000);
