-- Queries owned by the today module. Run inside a tenant-scoped transaction
-- (row-level security: only the person's own marks).

-- The person's marks on some rows (and on the items whose chasers they stopped).
-- name: MarksFor :many
SELECT item_key, mark, until FROM today_mark
WHERE user_id = app_current_user() AND item_key = ANY (@keys::text[]);

-- name: PutMark :one
INSERT INTO today_mark (tenant_id, user_id, item_key, mark, until)
VALUES (app_current_tenant(), app_current_user(), @item_key, @mark, sqlc.narg(until))
ON CONFLICT (tenant_id, user_id, item_key)
DO UPDATE SET mark = EXCLUDED.mark, until = EXCLUDED.until, marked_at = now()
RETURNING item_key, mark, until;

-- Undo: the row's mark and the stop kept under its item's key.
-- name: DeleteMarks :many
DELETE FROM today_mark WHERE user_id = app_current_user() AND item_key = ANY (@keys::text[])
RETURNING item_key, mark;

-- The side panel: rows marked done since the day began, and rows put off
-- since then until the next day or later.
-- name: MarkCounts :one
SELECT
  count(*) FILTER (WHERE mark = 'done')::integer AS done_today,
  count(*) FILTER (WHERE mark = 'later' AND until >= @tomorrow::timestamptz)::integer AS put_off
FROM today_mark
WHERE user_id = app_current_user() AND marked_at >= @day_start::timestamptz;
