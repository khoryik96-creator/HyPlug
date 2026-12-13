-- shortlists (1.184.0): fewer wrong taps on the client's shortlist link.
-- client_shortlist_candidate.decision: a third answer, "question" (the
--   client asks about the candidate first; the comment holds the question and
--   the stage does not move).
-- stage_before, step_before, stage_after: where the answer moved the
--   application from and to, so "Change my answer" (within 30 minutes) puts it
--   back; NULL when the answer did not move it. version_after: the
--   application's version once moved, so a move anyone made since (another
--   step, or away and back) is kept. stage_since_before: when it had entered
--   the stage it left, so put back it has been there as long as before.
-- changed_at, changed_from: when the client last took an answer back, and
--   which one, so the recruiter's bell says the answer was changed.
-- app_user.phone (identity): the person's own phone number, which the client
--   sees on the shortlist links they send (set in Settings > Your account).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE client_shortlist_candidate
  DROP CONSTRAINT client_shortlist_candidate_decision_check,
  ADD CONSTRAINT client_shortlist_candidate_decision_check CHECK (decision IN ('approved', 'rejected', 'question')),
  ADD COLUMN stage_before text CHECK (length(stage_before) <= 40),
  ADD COLUMN step_before text CHECK (length(step_before) <= 40),
  ADD COLUMN stage_after text CHECK (length(stage_after) <= 40),
  ADD COLUMN version_after integer,
  ADD COLUMN stage_since_before timestamptz,
  ADD COLUMN changed_at timestamptz,
  ADD COLUMN changed_from text CHECK (changed_from IN ('approved', 'rejected', 'question')),
  ADD CONSTRAINT client_shortlist_candidate_changed_check CHECK ((changed_at IS NULL) = (changed_from IS NULL));

ALTER TABLE app_user ADD COLUMN phone text CHECK (length(phone) BETWEEN 1 AND 40);

-- +goose Down
ALTER TABLE app_user DROP COLUMN IF EXISTS phone;
UPDATE client_shortlist_candidate SET decision = NULL, comment = NULL, answered_at = NULL WHERE decision = 'question';
ALTER TABLE client_shortlist_candidate
  DROP CONSTRAINT IF EXISTS client_shortlist_candidate_changed_check,
  DROP COLUMN IF EXISTS changed_from,
  DROP COLUMN IF EXISTS changed_at,
  DROP COLUMN IF EXISTS stage_since_before,
  DROP COLUMN IF EXISTS version_after,
  DROP COLUMN IF EXISTS stage_after,
  DROP COLUMN IF EXISTS step_before,
  DROP COLUMN IF EXISTS stage_before,
  DROP CONSTRAINT client_shortlist_candidate_decision_check,
  ADD CONSTRAINT client_shortlist_candidate_decision_check CHECK (decision IN ('approved', 'rejected'));
