-- +goose Up
-- What a CV Studio formatted CV says (CV Studio's structure and how deep each
-- nested bullet sits), kept so it can be edited on the page and laid out again;
-- and an edit while it is laid out, or when it could not be saved (so nothing
-- typed is lost). The table's policies (company, candidate scope) cover it.
ALTER TABLE studio_cv
  ADD COLUMN content         jsonb CHECK (content IS NULL OR jsonb_typeof(content) = 'object'),
  ADD COLUMN bullet_levels   jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(bullet_levels) = 'array'),
  ADD COLUMN content_version integer NOT NULL DEFAULT 1 CHECK (content_version >= 1),
  ADD COLUMN draft           jsonb CHECK (draft IS NULL OR jsonb_typeof(draft) = 'object'),
  ADD COLUMN draft_levels    jsonb CHECK (draft_levels IS NULL OR jsonb_typeof(draft_levels) = 'array'),
  ADD COLUMN draft_since     timestamptz, -- being laid out since then
  ADD COLUMN draft_error     text CHECK (length(draft_error) <= 2000),
  ADD COLUMN edited_by       text,
  ADD COLUMN edited_at       timestamptz;

-- +goose Down
ALTER TABLE studio_cv
  DROP COLUMN IF EXISTS content, DROP COLUMN IF EXISTS bullet_levels, DROP COLUMN IF EXISTS content_version,
  DROP COLUMN IF EXISTS draft, DROP COLUMN IF EXISTS draft_levels, DROP COLUMN IF EXISTS draft_since,
  DROP COLUMN IF EXISTS draft_error, DROP COLUMN IF EXISTS edited_by, DROP COLUMN IF EXISTS edited_at;
