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

-- A new candidate with the same phone (or the email JobAdder has for them) as
-- one already here and another name: the pair is put on the list to review
-- (once). Not when five are on it with that one already for the same: an
-- office's number, a made-up address (CandidateDuplicatePairs leaves those
-- shared by more than five out too).
-- name: AddDuplicateReview :execrows
INSERT INTO candidate_duplicate_review (tenant_id, candidate_id, other_id, reason, via)
SELECT app_current_tenant(), @candidate_id::text, @other_id::text, @reason::text, @via::text
WHERE (SELECT count(*) FROM candidate_duplicate_review d WHERE d.other_id = @other_id::text AND d.reason = @reason::text) < 5
ON CONFLICT (tenant_id, candidate_id, other_id) DO NOTHING;

-- Who in the Bin has one of these emails, this LinkedIn profile, or (by_phone)
-- only one of these numbers, with their names (compared, never shown).
-- name: CandidatesInBin :many
SELECT first_name::text, last_name::text, by_phone::boolean
FROM app_candidates_in_bin(@emails::text[], @linkedin_url::text, @phones::text[]);

-- What tells who a candidate is (also one in the Bin, for who may see it).
-- name: CandidateIdentity :one
SELECT first_name, last_name, email, alt_email, phone, alt_phone, coalesce(app_linkedin_profile(linkedin_url), '')::text AS profile
FROM candidate WHERE id = @id;

-- Candidates › Possible duplicates (1.192.0, part 2): every pair of candidates
-- that look like one person, with why, leaving out pairs someone said are not
-- the same person: the surest first (a shared phone, email or profile, then the
-- same name, then one alike: after a large import those alone would fill the
-- list), each newest first. Row-level security leaves out candidates in
-- the Bin (or merged away) and those the user may not see. The same phone
-- (either of two), email (either of two, any case) or LinkedIn profile, or the
-- same name (as SimilarCandidates normalises it), across everyone; a name at
-- least 60% alike (SimilarCandidates' rule) for the newest 300 candidates
-- against everyone; and the pairs on the review list (part 1: same phone or
-- email, another name), with how the newer one came in. A number, email or name
-- shared by more than five candidates (an office line) is left out.
-- name: CandidateDuplicatePairs :many
WITH vals AS (
  SELECT id, 'same_phone' AS reason, phone AS v FROM candidate WHERE phone IS NOT NULL
  UNION SELECT id, 'same_phone', alt_phone FROM candidate WHERE alt_phone IS NOT NULL
  UNION SELECT id, 'same_email', lower(email) FROM candidate WHERE email IS NOT NULL
  UNION SELECT id, 'same_email', lower(alt_email) FROM candidate WHERE alt_email IS NOT NULL
  UNION SELECT id, 'same_linkedin', app_linkedin_profile(linkedin_url) FROM candidate WHERE linkedin_url IS NOT NULL
  UNION SELECT id, 'same_name', name_text FROM candidate WHERE coalesce(name_text, '') <> ''
), shared AS (
  SELECT reason, v FROM vals WHERE v IS NOT NULL GROUP BY reason, v HAVING count(*) BETWEEN 2 AND 5
), found AS (
  SELECT least(x.id, y.id) AS a, greatest(x.id, y.id) AS b, x.reason
  FROM shared s JOIN vals x ON x.reason = s.reason AND x.v = s.v JOIN vals y ON y.reason = s.reason AND y.v = s.v AND y.id > x.id
  UNION
  SELECT least(r.id, c.id), greatest(r.id, c.id), 'similar_name'
  FROM (SELECT id, name_text FROM candidate WHERE coalesce(name_text, '') <> '' ORDER BY created_at DESC, id DESC LIMIT 300) r
  JOIN LATERAL (
    SELECT o.id FROM candidate o
    WHERE o.id <> r.id AND o.name_text <> r.name_text AND o.name_text % r.name_text
      AND similarity(o.name_text, r.name_text) >= 0.6
    ORDER BY similarity(o.name_text, r.name_text) DESC, o.id DESC LIMIT 5
  ) c ON true
  UNION
  SELECT least(d.candidate_id, d.other_id), greatest(d.candidate_id, d.other_id), d.reason FROM candidate_duplicate_review d
), pairs AS (
  SELECT f.a, f.b, array_agg(DISTINCT f.reason ORDER BY f.reason) AS reasons FROM found f GROUP BY f.a, f.b
)
SELECT p.a::text AS a_id, p.b::text AS b_id, p.reasons::text[] AS reasons,
       coalesce((SELECT d.via FROM candidate_duplicate_review d
         WHERE (d.candidate_id = p.a AND d.other_id = p.b) OR (d.candidate_id = p.b AND d.other_id = p.a) LIMIT 1), '')::text AS via
FROM pairs p
JOIN candidate ca ON ca.id = p.a
JOIN candidate cb ON cb.id = p.b
WHERE NOT EXISTS (SELECT 1 FROM candidate_not_duplicate n WHERE n.candidate_id = p.a AND n.other_id = p.b)
ORDER BY CASE WHEN p.reasons && ARRAY['same_phone', 'same_email', 'same_linkedin'] THEN 1 WHEN 'same_name' = ANY(p.reasons) THEN 2 ELSE 3 END,
         greatest(ca.created_at, cb.created_at) DESC, p.a, p.b
LIMIT 200;

-- The % operator's threshold for CandidateDuplicatePairs (60%, as
-- SimilarCandidates), for the rest of the transaction only.
-- name: SetSimilarNameThreshold :exec
SELECT set_config('pg_trgm.similarity_threshold', '0.6', true);

-- The two sides of the Possible duplicates list, side by side.
-- name: DuplicateSides :many
SELECT id, version, first_name, last_name, email, alt_email, phone, alt_phone, linkedin_url,
       current_title, current_company, location, created_at
FROM candidate WHERE id = ANY(@ids::text[]);

-- "Not the same person": the pair never comes back on the list.
-- name: MarkNotDuplicate :exec
INSERT INTO candidate_not_duplicate (tenant_id, candidate_id, other_id, decided_by)
VALUES (app_current_tenant(), least(@a::text, @b::text), greatest(@a::text, @b::text), coalesce(app_current_user(), 'system'))
ON CONFLICT DO NOTHING;

-- Who JobAdder archive people already are (1.205.0), a page at a time: the
-- candidates the user may see with one of these emails (either of two),
-- LinkedIn profiles (app_linkedin_profile's key) or numbers (international
-- form, either of two), with their names (compared in Go).
-- name: CandidatesWithAnyEmail :many
SELECT id, first_name, last_name, email, alt_email FROM candidate
WHERE binned_at IS NULL AND (email = ANY(@emails::text[]) OR alt_email = ANY(@emails::text[]))
ORDER BY id;

-- name: CandidatesWithAnyLinkedin :many
SELECT id, first_name, last_name, app_linkedin_profile(linkedin_url)::text AS profile FROM candidate
WHERE binned_at IS NULL AND linkedin_url IS NOT NULL AND app_linkedin_profile(linkedin_url) = ANY(@profiles::text[])
ORDER BY id;

-- name: CandidatesWithAnyPhone :many
SELECT id, first_name, last_name, phone, alt_phone FROM candidate
WHERE binned_at IS NULL AND (phone = ANY(@phones::text[]) OR alt_phone = ANY(@phones::text[]))
ORDER BY id;
