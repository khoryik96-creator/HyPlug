-- assistant_answer: Bola looks things up in HyPlug (1.301.0).
-- looked: how many times HyPlug looked things up for the question, so a look-up
--   run twice (its worker was stopped) adds nothing the second time.
-- needs: the permissions of what its answer was made from ("placements.fees:read"):
--   the answer is hidden from its own asker once their role no longer has one of
--   them, as one made from a CV's text is (used_cv). Names of permissions only.
-- people: "Contact n" is a client's contact as "Candidate n" is a candidate; up
--   to 700, since what is looked up names more people than the desk (00316).
-- question_ai keeps the amounts the recruiter typed: the AI sees them now (00327).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE assistant_answer
  ADD COLUMN looked smallint NOT NULL DEFAULT 0 CHECK (looked BETWEEN 0 AND 9),
  ADD COLUMN needs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(needs) <= 40),
  DROP CONSTRAINT assistant_answer_people_check,
  ADD CONSTRAINT assistant_answer_people_check CHECK (cardinality(people) <= 700);

-- +goose Down
UPDATE assistant_answer SET people = people[1:400] WHERE cardinality(people) > 400;
ALTER TABLE assistant_answer DROP COLUMN needs, DROP COLUMN looked,
  DROP CONSTRAINT assistant_answer_people_check,
  ADD CONSTRAINT assistant_answer_people_check CHECK (cardinality(people) <= 400);
