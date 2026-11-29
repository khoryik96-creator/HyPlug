-- +goose Up
-- dictations (1.65.0): speech to text for notes and emails.
--
-- A recording someone sent to be read into text by the speech model on the
-- server. The recording (storage_key) is deleted once read; the text is kept
-- only for its speaker to fetch, and dictations over an hour old are deleted
-- when the next one is made.
CREATE TABLE dictation (
  id          text PRIMARY KEY DEFAULT new_id('dic') CHECK (id ~ '^dic_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id   text NOT NULL REFERENCES tenant (id),
  created_by  text NOT NULL,
  status      text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'done', 'failed')),
  language    text NOT NULL CHECK (language IN ('en', 'ms', 'zh')),
  storage_key text CHECK (length(storage_key) <= 200),
  text        text CHECK (length(text) <= 20000),
  error       text CHECK (length(error) <= 500),
  seconds     double precision CHECK (seconds >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX dictation_age_idx ON dictation (tenant_id, created_at);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE dictation ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON dictation
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS dictation;
