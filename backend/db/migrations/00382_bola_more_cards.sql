-- +goose Up
-- Under one answer Bola may show up to sixteen things (1.299.1): five it
-- offers itself, five companies to pitch a candidate to, and the terms and
-- the benefits of up to three clients asked about. 00374 stopped at ten,
-- from before a client's terms were shown: with more, the question or its
-- answer was not saved.
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_actions_check,
  ADD CONSTRAINT assistant_answer_actions_check CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 16);

-- +goose Down
ALTER TABLE assistant_answer DROP CONSTRAINT IF EXISTS assistant_answer_actions_check,
  ADD CONSTRAINT assistant_answer_actions_check CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 10) NOT VALID;
