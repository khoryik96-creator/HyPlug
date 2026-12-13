-- candidates: who set a candidate's title, employer, industry, location,
-- phone and name (candidate_field_source): a person or a CV, and what a CV
-- says against a person's value (a suggestion, until someone answers it).

-- name: FieldSources :many
SELECT field, source, cv_value, cv_document_id, suggested_at, declined_value
FROM candidate_field_source WHERE candidate_id = @candidate_id ORDER BY field;

-- Set by a person, or by a CV: either way any suggestion is answered.
-- name: SetFieldSource :exec
INSERT INTO candidate_field_source (tenant_id, candidate_id, field, source)
VALUES (app_current_tenant(), @candidate_id, @field, @source)
ON CONFLICT (candidate_id, field) DO UPDATE
SET source = EXCLUDED.source, cv_value = NULL, cv_document_id = NULL, suggested_at = NULL, declined_value = NULL,
    updated_at = now();

-- What a CV says against a person's value (only while a person's value it is).
-- name: SuggestFieldValue :exec
UPDATE candidate_field_source
SET cv_value = @cv_value, cv_document_id = @cv_document_id, suggested_at = now(), updated_at = now()
WHERE candidate_id = @candidate_id AND field = @field AND source = 'person';

-- The suggestion answered by the CV itself (it now says what the person set).
-- name: ClearFieldSuggestion :execrows
UPDATE candidate_field_source
SET cv_value = NULL, cv_document_id = NULL, suggested_at = NULL, updated_at = now()
WHERE candidate_id = @candidate_id AND field = @field AND cv_value IS NOT NULL;

-- "Keep mine": the person's value stays theirs, and what the CV said is not
-- suggested again while a CV says the same.
-- name: DeclineFieldSuggestion :execrows
UPDATE candidate_field_source
SET declined_value = cv_value, cv_value = NULL, cv_document_id = NULL, suggested_at = NULL, updated_at = now()
WHERE candidate_id = @candidate_id AND field = @field AND cv_value IS NOT NULL;
