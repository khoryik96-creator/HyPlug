-- Renaming a word in the company's specialization, IT skills or
-- certifications list (Settings) renames it on every candidate who has it,
-- ignoring case: whoever owns them, binned ones too (app_rename_candidate_word,
-- which checks settings:manage). A candidate who already has the new word
-- keeps it once, where it came first. The version goes up, so a form opened
-- before shows a conflict instead of putting the old word back.

-- name: RenameCandidateWord :many
SELECT app_rename_candidate_word(@field::text, @from_word::text, @to_word::text)::text AS id;

-- Deleting an option of the company's candidate source or notice period list
-- (Settings) keeps it while candidates have it: these count them, run as the
-- system with app.show_binned on (everyone's, binned ones too).

-- name: CurrentCandidateTenant :one
SELECT app_current_tenant()::text;

-- name: CountCandidatesWithSource :one
SELECT count(*)::integer FROM candidate WHERE source = @source;

-- name: CountCandidatesWithNotice :one
SELECT count(*)::integer FROM candidate WHERE notice_period_value = @value AND notice_period_unit = @unit;
