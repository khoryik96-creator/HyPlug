-- Queries owned by the cvformats module. Run inside a tenant-scoped transaction.

-- name: ListTemplates :many
SELECT * FROM cv_template ORDER BY lower(name), id LIMIT 100;

-- name: GetTemplate :one
SELECT * FROM cv_template WHERE id = @id;

-- name: NewTemplateID :one
SELECT new_id('ctpl')::text;

-- name: InsertTemplate :one
INSERT INTO cv_template (id, tenant_id, name, storage_key, uploaded_by)
VALUES (@id, app_current_tenant(), @name, @storage_key, app_current_user())
RETURNING *;

-- name: DeleteTemplate :one
DELETE FROM cv_template WHERE id = @id RETURNING storage_key;

-- name: NewStudioCvID :one
SELECT new_id('scv')::text;

-- One run at a time per candidate: the second of two clicks waits here, then sees the first.
-- name: LockStudioCandidate :exec
SELECT pg_advisory_xact_lock(hashtextextended('studio_cv:' || app_current_tenant() || ':' || @candidate_id::text, 0));

-- A run still being made (one queued for over 15 minutes is taken as lost, so it never blocks for good).
-- name: StudioCvRunning :one
SELECT EXISTS (SELECT 1 FROM studio_cv WHERE candidate_id = @candidate_id AND status = 'queued' AND created_at > now() - interval '15 minutes');

-- name: InsertStudioCv :one
INSERT INTO studio_cv (id, tenant_id, candidate_id, source_document_id, blind, neutral_gender, correct_language, alignment, created_by, replace_document_ids)
VALUES (@id, app_current_tenant(), @candidate_id, @source_document_id, @blind, @neutral_gender, @correct_language, @alignment, app_current_user(), @replace_document_ids::text[])
RETURNING *;

-- name: GetStudioCv :one
SELECT * FROM studio_cv WHERE id = @id;

-- name: ListStudioCvs :many
SELECT * FROM studio_cv WHERE candidate_id = @candidate_id ORDER BY created_at DESC, id DESC LIMIT 10;

-- The run that made a formatted CV, however long ago (to edit it).
-- name: StudioCvsForDocument :many
SELECT * FROM studio_cv WHERE candidate_id = @candidate_id AND document_id = @document_id ORDER BY created_at DESC LIMIT 1;

-- name: FinishStudioCv :one
UPDATE studio_cv
   SET status = @status, document_id = sqlc.narg(document_id), file_name = sqlc.narg(file_name),
       error = sqlc.narg(error), warning = sqlc.narg(warning), pay_removed = @pay_removed, finished_at = now(),
       content = sqlc.narg(content), bullet_levels = COALESCE(sqlc.narg(bullet_levels)::jsonb, '[]'::jsonb)
 WHERE id = @id AND status = 'queued'
RETURNING *;

-- Editing on the page: one edit at a time per formatted CV.
-- name: LockStudioCv :one
SELECT * FROM studio_cv WHERE id = @id FOR UPDATE;

-- An edit to lay out: kept until it is saved, or with why it was not.
-- name: StartStudioCvEdit :one
UPDATE studio_cv
   SET draft = @draft, draft_levels = @draft_levels, draft_since = now(), draft_error = NULL, edited_by = app_current_user()
 WHERE id = @id
RETURNING *;

-- The edit laid out and saved as the new formatted CV: it becomes what the CV
-- says, less the contact details the worker took out of it (content).
-- name: SaveStudioCvEdit :one
UPDATE studio_cv
   SET content = coalesce(sqlc.narg(content)::jsonb, draft), bullet_levels = draft_levels, content_version = content_version + 1,
       document_id = @document_id, draft = NULL, draft_levels = NULL, draft_since = NULL, draft_error = NULL,
       edited_at = now()
 WHERE id = @id AND draft_since IS NOT NULL AND content_version = @content_version
RETURNING *;

-- The edit was not saved: kept, with why, to fix and save again.
-- name: FailStudioCvEdit :exec
UPDATE studio_cv SET draft_since = NULL, draft_error = @draft_error
 WHERE id = @id AND draft_since IS NOT NULL AND content_version = @content_version;

-- name: RecordStudioCvAIUse :exec
INSERT INTO studio_cv_ai_use (tenant_id, studio_cv_id, tokens) VALUES (app_current_tenant(), @studio_cv_id, @tokens);


-- How a formatted CV was made (blind, with salary): one with the salary goes to
-- a client only from those who may see salaries.
-- from_upload: an edit of a formatted CV the agency uploaded, not one HyPlug made.
-- name: RecordFormattedCv :exec
INSERT INTO formatted_cv (tenant_id, document_id, candidate_id, blind, include_salary, from_upload)
VALUES (app_current_tenant(), @document_id, @candidate_id, @blind, @include_salary, @from_upload)
ON CONFLICT (tenant_id, document_id) DO NOTHING;

-- name: GetFormattedCv :one
SELECT * FROM formatted_cv WHERE document_id = @document_id;

-- name: GetFormattedCvs :many
SELECT * FROM formatted_cv WHERE document_id = ANY(@document_ids::text[]);

-- The CV Studio runs a user started that finished since a moment, for their
-- notifications (row-level security leaves out candidates they may not see).
-- name: StudioCvsFinishedBy :many
SELECT id, candidate_id, status, blind, finished_at FROM studio_cv
WHERE created_by = @user_id AND status IN ('done', 'failed') AND finished_at >= @since
ORDER BY finished_at DESC LIMIT 50;

-- A formatted CV opened in the Word-like editor (office_edit).
-- name: OpenOfficeEdit :one
-- Opened again while it is being edited (by someone else): the same doc_key,
-- so they edit it together; else a new one (the editor takes an edit's key
-- once), and how the edit before it ended is kept as the last one (last_*):
-- one being saved for too long (stale, as the caller decided) as failed, with
-- @stale_message.
INSERT INTO office_edit (tenant_id, document_id, candidate_id, opened_by, doc_key, include_salary)
VALUES (app_current_tenant(), @document_id, @candidate_id, app_current_user(), @doc_key, @include_salary)
ON CONFLICT (tenant_id, document_id) DO UPDATE
  SET opened_by = EXCLUDED.opened_by, opened_at = now(), candidate_id = EXCLUDED.candidate_id,
      include_salary = EXCLUDED.include_salary,
      doc_key = CASE WHEN office_edit.state = 'open' THEN office_edit.doc_key ELSE EXCLUDED.doc_key END,
      last_key = CASE WHEN office_edit.state = 'open' THEN office_edit.last_key ELSE office_edit.doc_key END,
      last_state = CASE WHEN office_edit.state = 'open' THEN office_edit.last_state
                        WHEN office_edit.state = 'saving' THEN 'failed' ELSE office_edit.state END,
      last_saved_document_id = CASE WHEN office_edit.state = 'open' THEN office_edit.last_saved_document_id ELSE office_edit.saved_document_id END,
      last_message = CASE WHEN office_edit.state = 'open' THEN office_edit.last_message
                          WHEN office_edit.state = 'saving' THEN @stale_message::text ELSE office_edit.message END,
      -- Whether the person whose changes are kept opened this edit (joined, or opened it anew).
      kept_by_opened = coalesce(office_edit.kept_by = app_current_user(), false)
                       OR (office_edit.state = 'open' AND office_edit.kept_by_opened),
      state = 'open', saved_document_id = NULL, message = NULL, updated_at = now()
RETURNING tenant_id, document_id, candidate_id, opened_by, opened_at, doc_key, state, saved_document_id, message, updated_at,
  (kept_docx IS NOT NULL)::boolean AS kept, saved_key, last_key, last_state, last_saved_document_id, last_message, kept_by;

-- name: GetOfficeEdit :one
SELECT tenant_id, document_id, candidate_id, opened_by, opened_at, doc_key, state, saved_document_id, message, updated_at,
  (kept_docx IS NOT NULL)::boolean AS kept, saved_key, last_key, last_state, last_saved_document_id, last_message, kept_by
FROM office_edit WHERE document_id = @document_id;

-- name: LockOfficeEdit :one
SELECT tenant_id, document_id, candidate_id, opened_by, opened_at, doc_key, state, saved_document_id, message, updated_at,
  (kept_docx IS NOT NULL)::boolean AS kept, saved_key, kept_by, kept_by_opened, last_saved_key
FROM office_edit WHERE document_id = @document_id FOR UPDATE;

-- name: SetOfficeEdit :exec
UPDATE office_edit SET state = @state, saved_document_id = sqlc.narg(saved_document_id), message = sqlc.narg(message), updated_at = now()
WHERE document_id = @document_id;

-- The edit doc_key saved in place of the document (the same answer again is
-- saved once); NULL: a kept edit saved, which no answer of the editor's is.
-- name: OfficeEditSaved :exec
UPDATE office_edit SET state = 'saved', saved_document_id = @saved_document_id, saved_key = @doc_key, message = NULL,
  kept_docx = NULL, kept_by = NULL, kept_by_opened = false, updated_at = now()
WHERE document_id = @document_id;

-- A late answer for an edit that has ended, saved: its key (the same answer
-- again is saved once), and, for the edit before the current one (last_key),
-- how that edit went, never the current one's outcome.
-- name: OfficeLateEditSaved :exec
UPDATE office_edit SET last_saved_key = @doc_key,
  last_state = CASE WHEN last_key = @doc_key THEN 'saved' ELSE last_state END,
  last_saved_document_id = CASE WHEN last_key = @doc_key THEN @saved_document_id ELSE last_saved_document_id END,
  last_message = CASE WHEN last_key = @doc_key THEN NULL ELSE last_message END
WHERE document_id = @document_id;

-- What the edit doc_key of a document was saved as (the current edit, or
-- the one before it): where that edit's own later answers go once it replaced it.
-- name: OfficeEditSavedAs :one
SELECT coalesce(CASE WHEN doc_key = @doc_key AND state = 'saved' THEN saved_document_id
                     WHEN last_key = @doc_key AND last_state = 'saved' THEN last_saved_document_id END, '')::text AS saved_as
FROM office_edit WHERE document_id = @document_id;

-- An edit not saved, kept to open again in its place, with whose changes they
-- are (kept_by); not yet opened by them (the edit open now, if any, opened
-- what was kept before).
-- name: KeepOfficeEdit :exec
UPDATE office_edit SET kept_docx = @kept_docx, kept_by = sqlc.narg(kept_by), kept_by_opened = false WHERE document_id = @document_id;

-- name: KeptOfficeEdit :one
SELECT kept_docx FROM office_edit WHERE document_id = @document_id AND kept_docx IS NOT NULL;

-- A run's formatted CV replaced by an edit in the Word-like editor: the run no
-- longer says what it does (what it kept is cleared with it: 00241).
-- name: UnlinkStudioCv :exec
UPDATE studio_cv SET document_id = NULL WHERE document_id = @document_id;

-- The formatted CVs that are not as a CV Studio run made them: saved from the
-- Word-like editor (UnlinkStudioCv), or from the template before CV Studio.
-- name: CvsEditedInWord :many
SELECT f.document_id FROM formatted_cv f
WHERE NOT EXISTS (SELECT 1 FROM studio_cv s WHERE s.document_id = f.document_id);

-- A formatted CV renamed: the CV Studio run that made it keeps the name, so an
-- edit saved from the page later is saved under it.
-- name: RenameStudioCvFile :exec
UPDATE studio_cv SET file_name = @file_name WHERE document_id = @document_id;

-- A candidate merge that can be undone for 30 days (1.192.0): the CV Studio
-- runs, formatted CVs and Word-like edits it moved, and only those back.
-- name: MoveStudioCvsNoted :many
UPDATE studio_cv SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING id;

-- name: MoveStudioCvsBack :many
UPDATE studio_cv SET candidate_id = @to_id WHERE candidate_id = @from_id AND id = ANY(@ids::text[]) RETURNING id;

-- name: MoveFormattedCvsNoted :many
UPDATE formatted_cv SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING document_id;

-- name: MoveFormattedCvsBack :many
UPDATE formatted_cv SET candidate_id = @to_id WHERE candidate_id = @from_id AND document_id = ANY(@document_ids::text[]) RETURNING document_id;

-- name: MoveOfficeEditsNoted :many
UPDATE office_edit SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING document_id;

-- name: MoveOfficeEditsBack :many
UPDATE office_edit SET candidate_id = @to_id WHERE candidate_id = @from_id AND document_id = ANY(@document_ids::text[]) RETURNING document_id;

-- name: MoveContactLeaksNoted :many
UPDATE cv_contact_leak SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING document_id;

-- name: MoveContactLeaksBack :many
UPDATE cv_contact_leak SET candidate_id = @to_id WHERE candidate_id = @from_id AND document_id = ANY(@document_ids::text[]) RETURNING document_id;

-- Formatted CVs made before 1.254.14 that showed the candidate's contact
-- details (contact_clean.go). One known already is left as it is.
-- name: InsertContactLeak :exec
INSERT INTO cv_contact_leak (tenant_id, document_id, candidate_id, made_by, file_name, kinds, status, cleaning_since, sent)
VALUES (app_current_tenant(), @document_id, @candidate_id, @made_by, @file_name, @kinds::text[], @status, sqlc.narg(cleaning_since), @sent)
ON CONFLICT (tenant_id, document_id) DO NOTHING;

-- name: ContactLeak :one
SELECT * FROM cv_contact_leak WHERE document_id = @document_id;

-- Whether HyPlug made this one, taking the details out of another: one that
-- shows some still is a person's to do, never laid out again and again.
-- name: IsCleanedCopy :one
SELECT EXISTS (SELECT 1 FROM cv_contact_leak WHERE clean_document_id = @document_id::text);

-- Whether CVs are being laid out again without the details: the next few wait for them.
-- name: ContactLeaksBeingCleaned :one
SELECT count(*) FROM cv_contact_leak WHERE status = 'cleaning' AND cleaning_since > @since::timestamptz;

-- Those whose laying out never came back.
-- name: GiveUpContactLeaks :exec
UPDATE cv_contact_leak SET status = 'by_hand' WHERE status = 'cleaning' AND cleaning_since <= @since::timestamptz;

-- name: ContactLeakByHand :exec
UPDATE cv_contact_leak SET status = 'by_hand' WHERE document_id = @document_id AND status = 'cleaning';

-- A clean file took its place: cleaned, or by_hand when no job is left in it.
-- sent is where it had gone out by then.
-- name: ContactLeakCleaned :exec
UPDATE cv_contact_leak SET status = @status, clean_document_id = @clean_document_id, cleaned_at = now(), sent = @sent
WHERE document_id = @document_id;

-- Where one that shows them still has gone by now.
-- name: SetContactLeakSent :exec
UPDATE cv_contact_leak SET sent = @sent WHERE document_id = @document_id AND status <> 'cleaned';

-- Not done yet, the newest first.
-- name: OpenContactLeaks :many
SELECT * FROM cv_contact_leak WHERE status <> 'asked' AND done_at IS NULL ORDER BY found_at DESC, document_id DESC LIMIT 2000;

-- name: FinishContactLeaks :many
UPDATE cv_contact_leak SET done_at = now(), done_by = app_current_user()
WHERE document_id = ANY(@document_ids::text[]) AND status IN ('cleaned', 'by_hand') AND done_at IS NULL
RETURNING document_id, candidate_id;

-- HyPlug lays a CV out again by itself: as an edit, whose it was before.
-- name: StartStudioCvCleaning :one
UPDATE studio_cv
   SET draft = content, draft_levels = bullet_levels, draft_since = now(), draft_error = NULL
 WHERE id = @id AND draft IS NULL AND content IS NOT NULL
RETURNING *;

-- What HyPlug asked for by itself was not laid out: nothing is kept of it.
-- name: DropStudioCvCleaning :exec
UPDATE studio_cv SET draft = NULL, draft_levels = NULL, draft_since = NULL, draft_error = NULL WHERE id = @id;
