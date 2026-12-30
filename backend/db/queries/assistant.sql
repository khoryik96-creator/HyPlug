-- Queries owned by the assistant module. Run inside a tenant-scoped transaction.

-- actions: what HyPlug itself offers with the answer (whom to pitch, 1.283.0).
-- needs: the permissions of what it is made from (1.301.0).
-- name: InsertAnswer :one
INSERT INTO assistant_answer (tenant_id, user_id, subject_type, subject_id, kind, question, used_cv, read, people, market_scope, focus, dropped, question_ai, actions, needs)
VALUES (app_current_tenant(), app_current_user(), @subject_type, @subject_id, @kind, sqlc.narg(question), @used_cv, sqlc.narg(read), @people::text[],
        CASE WHEN @kind = 'market_map' THEN current_setting('app.scope_users', true) || ':' || current_setting('app.scope_jobs', true) END,
        @focus::jsonb, sqlc.narg(dropped), sqlc.narg(question_ai), @actions::jsonb, coalesce(@needs::text[], '{}'))
RETURNING *;

-- An answer HyPlug gives itself, at once (1.299.0): no AI, so no model or tokens.
-- name: InsertOwnAnswer :one
INSERT INTO assistant_answer (tenant_id, user_id, subject_type, subject_id, kind, question, focus, question_ai, actions, status, answer, answered_at)
VALUES (app_current_tenant(), app_current_user(), @subject_type, @subject_id, @kind, sqlc.narg(question),
        @focus::jsonb, sqlc.narg(question_ai), @actions::jsonb, 'done', @answer, now())
RETURNING *;

-- The user's own answers about one subject, newest first.
-- name: ListAnswers :many
SELECT * FROM assistant_answer
WHERE user_id = app_current_user() AND subject_type = @subject_type AND subject_id = @subject_id
  AND (NOT used_cv OR app_has_permission('documents:read'))
  AND (subject_type NOT IN ('candidate','application') OR app_has_permission('candidates:read'))
  AND (subject_type NOT IN ('job','application') OR app_has_permission('jobs:read'))
  AND (subject_type <> 'application' OR app_has_permission('pipeline:read'))
  AND (subject_type <> 'chat' OR created_at > now() - interval '30 days') -- Owl keeps 30 days (1.163.0)
  AND (kind <> 'market_map' OR (app_has_permission('candidates:read') AND
       (app_scope_all() OR market_scope = current_setting('app.scope_users', true) || ':' || current_setting('app.scope_jobs', true))))
  AND app_has_permissions(needs) -- what it was made from (1.301.0)
ORDER BY created_at DESC, id DESC
LIMIT 20;

-- Who the asker's own chat is about (Bola remembers, 1.241.0): the newest
-- focus of the last 30 days, newest first. Ids only, so an answer hidden for
-- the CV text it used still says who the chat was about; every id is read
-- again as the user may see it now.
-- name: ChatFocus :many
SELECT focus, created_at FROM assistant_answer
WHERE user_id = app_current_user() AND subject_type = 'chat' AND subject_id = @subject_id
  AND created_at > now() - interval '30 days' AND focus <> '{}'::jsonb
ORDER BY created_at DESC, id DESC
LIMIT 5;

-- Once: no row when it was answered already (a repeated result). Returns who
-- asked. The AI's offers go before HyPlug's own.
-- name: SaveAnswer :one
UPDATE assistant_answer
SET status = @status, answer = sqlc.narg(answer), error = sqlc.narg(error), model = sqlc.narg(model),
    input_tokens = @input_tokens, output_tokens = @output_tokens, actions = @actions::jsonb || actions, answered_at = now()
WHERE id = @id AND status = 'queued'
RETURNING user_id;

-- A Bola chat answer's first sentences while the AI writes the rest
-- (1.243.0), never once the whole answer is in. A part the saved one starts
-- with is an earlier one saved late (parts can be saved out of order): left.
-- Any other replaces it, a retry's too (it writes the answer anew).
-- name: SaveAnswerPart :execrows
UPDATE assistant_answer SET answer = @answer::text
WHERE id = @id AND status = 'queued' AND subject_type = 'chat'
  AND NOT starts_with(coalesce(answer, ''), @answer::text);

-- name: InsertEmail :one
INSERT INTO assistant_email (tenant_id, user_id, mode)
VALUES (app_current_tenant(), app_current_user(), @mode)
RETURNING *;

-- Only the person it was written for sees it.
-- name: GetEmail :one
SELECT * FROM assistant_email WHERE id = @id AND user_id = app_current_user();

-- Once: no row when it was saved already (a repeated result). Returns who asked.
-- name: SaveEmail :one
UPDATE assistant_email
SET status = @status, subject = sqlc.narg(subject), body = sqlc.narg(body), error = sqlc.narg(error), model = sqlc.narg(model),
    input_tokens = @input_tokens, output_tokens = @output_tokens, written_at = now()
WHERE id = @id AND status = 'queued'
RETURNING user_id;

-- An Owl chat message, 30 days after it was asked (1.163.0).
-- name: DeleteChatAnswer :execrows
DELETE FROM assistant_answer WHERE id = @id AND subject_type = 'chat';

-- What the AI said about records deleted for good (the Bin): it describes them.
-- name: ForgetAnswers :exec
DELETE FROM assistant_answer WHERE subject_type = @subject_type AND subject_id = ANY (@ids::text[]);

-- An answer still being read: whether it is a chat (its answer is guarded:
-- Bola never exports) and who "Candidate n" is in it (Bola's proposals name
-- labels: only those of its people are kept, 1.232.0).
-- name: QueuedAnswer :one
SELECT subject_type, people, question FROM assistant_answer WHERE id = @id AND status = 'queued';

-- A chat question HyPlug is to look things up for (1.301.0): who asked, and
-- who its labels are so far. No row: answered, or forgotten, meanwhile.
-- name: AskedToLookUp :one
SELECT user_id, people, looked FROM assistant_answer WHERE id = @id AND status = 'queued' AND subject_type = 'chat';

-- HyPlug looked things up for it in this round, once: no row when that was
-- done already (its job ran twice) or the answer is in. The part of an answer
-- shown so far goes: what comes now is written with what was found.
-- name: LookedUp :execrows
UPDATE assistant_answer
SET looked = @round::smallint, people = @people::text[], question_ai = coalesce(sqlc.narg(question_ai), question_ai), answer = NULL,
    needs = ARRAY(SELECT DISTINCT need FROM unnest(needs || @needs::text[]) AS need ORDER BY need)
WHERE id = @id AND status = 'queued' AND looked < @round::smallint;

-- One of Bola's offers on your own chat answer, marked done once (1.232.0),
-- with the folder a search or folder offer saved to (1.250.0), and, for a
-- reminder, that its placeholder on the calendar is still to come and the
-- note (of a candidate's) that it goes with (1.253.13).
-- name: MarkActionDone :one
UPDATE assistant_answer
SET actions = jsonb_set(actions, ARRAY[(@idx::int)::text],
  (actions -> @idx::int) || jsonb_strip_nulls(jsonb_build_object('done', @said::text, 'folderId', sqlc.narg(folder_id)::text,
    'onCalendar', CASE WHEN (actions -> @idx::int) ->> 'kind' IN ('remind', 'remind_me') THEN sqlc.narg(on_calendar)::boolean END,
    'noteId', CASE WHEN (actions -> @idx::int) ->> 'kind' = 'remind' THEN sqlc.narg(note_id)::text END)))
WHERE id = @id AND user_id = app_current_user() AND subject_type = 'chat' AND app_has_permissions(needs)
  AND @idx::int < jsonb_array_length(actions) AND (actions -> @idx::int) -> 'done' IS NULL
RETURNING *;

-- A reminder's placeholder is made with this row locked, in one transaction
-- with its mark: two presses (or two devices) take turns, and the answer
-- never says other than what is on the calendar (1.253.13).
-- name: LockOwnChatAnswer :one
SELECT * FROM assistant_answer WHERE id = @id AND user_id = app_current_user() AND subject_type = 'chat' AND app_has_permissions(needs) FOR UPDATE;

-- Set as well, when the press's own mark was lost.
-- name: MarkActionOnCalendar :one
UPDATE assistant_answer
SET actions = jsonb_set(actions, ARRAY[(@idx::int)::text],
  jsonb_build_object('done', @said::text) || (actions -> @idx::int) || jsonb_build_object('onCalendar', true))
WHERE id = @id
RETURNING *;

-- name: OwnChatAnswer :one
SELECT * FROM assistant_answer WHERE id = @id AND user_id = app_current_user() AND subject_type = 'chat' AND app_has_permissions(needs);

-- Bola learns (1.244.0): a thumbs up or down on one's own chat answer, the
-- second press replacing the first (changed words ask for approval again:
-- the table's trigger). The cleaned question and correction only, never the
-- answer. Lessons are used and shown for 180 days.
-- name: SaveLesson :one
INSERT INTO assistant_lesson (tenant_id, user_id, answer_id, rating, question, correction)
VALUES (app_current_tenant(), app_current_user(), @answer_id, @rating, @question, sqlc.narg(correction))
ON CONFLICT (tenant_id, answer_id) DO UPDATE
SET rating = EXCLUDED.rating, question = EXCLUDED.question, correction = EXCLUDED.correction, updated_at = now()
WHERE assistant_lesson.user_id = app_current_user()
RETURNING *;

-- name: DeleteOwnLesson :execrows
DELETE FROM assistant_lesson WHERE answer_id = @answer_id AND user_id = app_current_user();

-- The asker's own thumbs on some of their answers.
-- name: OwnLessons :many
SELECT answer_id, rating, correction FROM assistant_lesson
WHERE user_id = app_current_user() AND answer_id = ANY (@answer_ids::text[]);

-- The corrections a chat question may use, for the AI to rank by meaning:
-- the asker's own and those the owner approved (never another's waiting,
-- even for the owner), of the last 180 days, the newest 10 of each giver, so
-- no one pushes out everyone else's.
-- name: LessonsForAsk :many
SELECT l.rating, l.question, l.correction::text AS correction FROM (
  SELECT rating, question, correction, updated_at, id,
         row_number() OVER (PARTITION BY user_id ORDER BY updated_at DESC, id DESC) AS nth
  FROM assistant_lesson
  WHERE correction IS NOT NULL AND updated_at > now() - interval '180 days'
    AND (approved_at IS NOT NULL OR user_id = app_current_user())
) l
WHERE l.nth <= @per_giver::int
ORDER BY l.updated_at DESC, l.id DESC
LIMIT @lim;

-- Settings › Bola: what Bola learned, newest first, exactly as kept.
-- name: ListLessons :many
SELECT id, rating, question, correction, approved_at, created_at, updated_at FROM assistant_lesson
WHERE updated_at > now() - interval '180 days'
ORDER BY updated_at DESC, id DESC
LIMIT 200;

-- Approves the words the owner saw (updated_at as listed): none if its giver
-- changed them since (LessonSeen tells which).
-- name: ApproveLesson :one
UPDATE assistant_lesson SET approved_by = coalesce(approved_by, app_current_user()), approved_at = coalesce(approved_at, now())
WHERE id = @id AND updated_at = @seen AND correction IS NOT NULL AND updated_at > now() - interval '180 days'
RETURNING rating;

-- name: LessonSeen :one
SELECT updated_at FROM assistant_lesson
WHERE id = @id AND correction IS NOT NULL AND updated_at > now() - interval '180 days';

-- name: DeleteLesson :one
DELETE FROM assistant_lesson WHERE id = @id RETURNING rating;

-- Lessons past 180 days, deleted as chats expire.
-- name: DeleteExpiredLessons :execrows
DELETE FROM assistant_lesson WHERE updated_at <= now() - interval '180 days';
