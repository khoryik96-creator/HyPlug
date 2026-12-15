-- +goose Up
-- A full call's summary (1.202.0): short points under fixed headings
-- (situation, what they want, notice and availability, concerns, next
-- steps), written by the company's AI from the whole call as recorded (a
-- note of kind transcript), salary, money and amounts taken out first. One
-- per full call, kept beside it and gone with it. It is no more visible than
-- its note: a full call is sensitive and needs the salary permission too, so
-- whoever may not read the note may not read, write or change its summary
-- either, enforced here (note_visible), not only by the screens.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE call_summary (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  note_id    text PRIMARY KEY REFERENCES note (id) ON DELETE CASCADE,
  -- Which time it was asked for: an older run's answer is not kept.
  run        integer NOT NULL DEFAULT 1 CHECK (run >= 1),
  status     text NOT NULL CHECK (status IN ('writing', 'done', 'failed')),
  -- [{"heading": "situation", "points": ["…"]}, …] once done.
  sections   jsonb CHECK (sections IS NULL OR jsonb_typeof(sections) = 'array'),
  error      text CHECK (error IS NULL OR length(error) <= 500),
  model      text CHECK (model IS NULL OR length(model) <= 200),
  asked_by   text NOT NULL,
  asked_at   timestamptz NOT NULL DEFAULT now(),
  written_at timestamptz
);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE call_summary ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON call_summary
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON call_summary AS RESTRICTIVE
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id))
  WITH CHECK (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- +goose Down
DROP TABLE IF EXISTS call_summary;
