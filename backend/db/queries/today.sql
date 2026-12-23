-- Queries owned by the today module. Run inside a tenant-scoped transaction
-- (row-level security: only the person's own marks and archive), but for the
-- upkeep's, which serves every company.

-- The person's marks on some rows (and on the items whose chasers they
-- stopped), with what each row was about when they marked it.
-- name: MarksFor :many
SELECT item_key, mark, until, fact_at, marked_at FROM today_mark
WHERE user_id = app_current_user() AND item_key = ANY (@keys::text[]);

-- name: PutMark :exec
INSERT INTO today_mark (tenant_id, user_id, item_key, mark, until, fact_at, marked_at)
VALUES (app_current_tenant(), app_current_user(), @item_key, @mark, sqlc.narg(until), sqlc.narg(fact_at), @marked_at)
ON CONFLICT (tenant_id, user_id, item_key)
DO UPDATE SET mark = EXCLUDED.mark, until = EXCLUDED.until, fact_at = EXCLUDED.fact_at, marked_at = EXCLUDED.marked_at;

-- Undo: the row's mark.
-- name: DeleteMark :one
DELETE FROM today_mark WHERE user_id = app_current_user() AND item_key = @item_key
RETURNING mark, marked_at;

-- The side panel: rows put off since the day began until the next day or later.
-- name: PutOffCount :one
SELECT count(*)::integer FROM today_mark
WHERE user_id = app_current_user() AND mark = 'later' AND marked_at >= @day_start::timestamptz AND until >= @tomorrow::timestamptz;

-- The archive (1.259.0): the row goes to it, once for the same facts.
-- name: PutDone :exec
INSERT INTO today_done (tenant_id, user_id, item_key, fact_at, how, done_at, candidate_id, application_id, job_id, number)
VALUES (app_current_tenant(), app_current_user(), @item_key, @fact_at, @how, @done_at,
        sqlc.narg(candidate_id), sqlc.narg(application_id), sqlc.narg(job_id), @number)
ON CONFLICT (tenant_id, user_id, item_key, fact_at)
DO UPDATE SET how = EXCLUDED.how, done_at = EXCLUDED.done_at, candidate_id = EXCLUDED.candidate_id,
  application_id = EXCLUDED.application_id, job_id = EXCLUDED.job_id, number = EXCLUDED.number;

-- Put back: what that mark put in the archive leaves it (a task: whenever
-- it was ticked off).
-- name: DeleteDone :exec
DELETE FROM today_done
WHERE user_id = app_current_user() AND item_key = @item_key AND how = 'done' AND (done_at = @done_at OR @is_task::boolean);

-- A row done before, back for something new and marked again: with that
-- mark undone, what was done before stays done.
-- name: RestoreMark :exec
INSERT INTO today_mark (tenant_id, user_id, item_key, mark, fact_at, marked_at)
SELECT d.tenant_id, d.user_id, d.item_key, 'done', d.fact_at, d.done_at FROM today_done d
WHERE d.user_id = app_current_user() AND d.item_key = @item_key AND d.how = 'done'
ORDER BY d.done_at DESC LIMIT 1
ON CONFLICT DO NOTHING;

-- What the person finished since a moment, newest first (at most 5000: 30
-- days of 160 a day; the page shown is cut from them, no query per row).
-- name: DoneSince :many
SELECT item_key, fact_at, how, done_at, candidate_id, application_id, job_id, number FROM today_done
WHERE user_id = app_current_user() AND done_at > @since::timestamptz
ORDER BY done_at DESC, item_key DESC LIMIT 5000;

-- name: ForgetOldDone :one
SELECT today_forget_old_done()::integer;
