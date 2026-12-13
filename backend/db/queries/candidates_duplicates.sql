-- The one duplicate check (1.192.0): who someone coming in already is, any
-- way they come in. Owned by the candidates module.

-- Another candidate than @self_id with this LinkedIn profile, across the
-- company and whoever may see them (only the id).
-- name: OtherCandidateWithLinkedin :one
SELECT id::text FROM app_candidate_with_linkedin_except(@linkedin_url::text, @self_id::text);

-- The candidates other than @self_id with one of these numbers (in
-- international form) as their phone or their alternate one, across the
-- company and whoever may see them, with their names (compared, never shown).
-- name: CandidatesWithPhone :many
SELECT id::text, first_name::text, last_name::text FROM app_candidates_with_phone(@phones::text[], @self_id::text);

-- Holds a phone number until the transaction ends, so two people coming in
-- with the same number at once cannot both find nobody.
-- name: LockCandidatePhone :exec
SELECT pg_advisory_xact_lock(hashtextextended('candidate phone ' || app_current_tenant() || ' ' || @phone::text, 0));

-- A new candidate with the same phone as one already here and another name:
-- the pair is put on the list to review (once).
-- name: AddDuplicateReview :execrows
INSERT INTO candidate_duplicate_review (tenant_id, candidate_id, other_id, reason, via)
VALUES (app_current_tenant(), @candidate_id, @other_id, @reason, @via)
ON CONFLICT (tenant_id, candidate_id, other_id) DO NOTHING;
