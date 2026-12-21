-- assistant_answer: what Bola remembers of a chat (Bola remembers, 1.241.0).
-- focus: what the question was about, ids only, never names or values:
--   {"c":[candidate ids <=3, newest first],"by":"drop"?,"p":candidate page?,
--    "d":doc id?,"do":its candidate?,"s":{"k":job|company|contact,"id":...}?,
--    "x":{"k":kind,"id":...,"of":candidate of a CV?}?  (the last record dropped)}
-- dropped: the record dropped on Bola for this question (the "Dropped:" chip), id only.
-- question_ai: the question as the AI could see it when asked (no money, the
--   page's person as "the person", HyPlug's candidates as this row's labels),
--   so an old Owl question never brings a LinkedIn name back later.
-- Private like the row (RESTRICTIVE own_chat), deleted with it after 30 days
-- (assistant.chat_expire). Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE assistant_answer
  ADD COLUMN focus jsonb NOT NULL DEFAULT '{}'
    CHECK (jsonb_typeof(focus) = 'object' AND octet_length(focus::text) <= 1024),
  ADD COLUMN dropped text
    CHECK (dropped IS NULL OR dropped ~ '^(cand|doc|jo|comp|cont)_[0-9a-z]{1,36}$'),
  ADD COLUMN question_ai text
    CHECK (question_ai IS NULL OR char_length(question_ai) <= 1200);

-- +goose Down
ALTER TABLE assistant_answer DROP COLUMN question_ai, DROP COLUMN dropped, DROP COLUMN focus;
