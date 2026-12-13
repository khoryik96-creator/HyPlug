-- today module: the dashboard's Today list (1.191.0). The list itself is
-- not stored: it is worked out from the other modules' records when asked,
-- as the person may see them. This table keeps only each person's marks on
-- its rows, by the row's key (its kind and the ids it is about, never a
-- name): done (gone for good), later (gone until a time) and stop (no more
-- chasers of that kind for that item, kept under the item's key).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE today_mark (
  tenant_id text NOT NULL REFERENCES tenant (id),
  user_id   text NOT NULL,
  item_key  text NOT NULL CHECK (item_key ~ '^[a-z_]{1,30}:[A-Za-z0-9_:.-]{1,200}$'),
  mark      text NOT NULL CHECK (mark IN ('done', 'later', 'stop')),
  until     timestamptz,
  marked_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((mark = 'later') = (until IS NOT NULL)),
  PRIMARY KEY (tenant_id, user_id, item_key),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
-- Done today and put off today (the side panel's counts).
CREATE INDEX today_mark_marked_idx ON today_mark (tenant_id, user_id, marked_at DESC);

-- Every table holding tenant data has row-level security (a test checks
-- this). Each person reads and changes only their own marks.
ALTER TABLE today_mark ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON today_mark
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY own_row ON today_mark AS RESTRICTIVE
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());

-- +goose Down
DROP TABLE IF EXISTS today_mark;
