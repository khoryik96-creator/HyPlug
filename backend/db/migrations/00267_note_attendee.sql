-- +goose Up
-- note_attendee (1.155.0): who else joined a client meeting or an internal
-- interview. Each is credited with it on their dashboard and in reports, as
-- its writer is (a meeting counts once in a team's total). Only people who
-- may read the note can be listed (the service checks this as them), and only
-- on those two kinds of note. Who joined shows only with its note: a
-- sensitive note, or one on a candidate out of the reader's scope, hides it
-- too. It goes with its note.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE note_attendee (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  note_id    text NOT NULL REFERENCES note (id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES app_user (id),
  position   integer NOT NULL DEFAULT 0, -- the order they were listed in
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, user_id)
);
CREATE INDEX note_attendee_user_idx ON note_attendee (tenant_id, user_id);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE note_attendee ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_attendee
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_attendee AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- +goose Down
DROP TABLE IF EXISTS note_attendee;
