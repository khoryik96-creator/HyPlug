-- +goose Up
-- notes (1.66.0): a kept call (kind transcript) holds the salary talk, so only
-- roles that see salaries (candidates.compensation:read) read, keep, move or
-- delete one, as well as needing notes.sensitive:read: a role given sensitive
-- notes but not salaries never sees a salary in a call. Its length leaves room
-- for the line saying who made the call and when.
DROP POLICY IF EXISTS note_select ON note;
CREATE POLICY note_select ON note FOR SELECT
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read'))
    AND (kind <> 'transcript' OR app_has_permission('candidates.compensation:read')));
DROP POLICY IF EXISTS note_insert ON note;
CREATE POLICY note_insert ON note FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read'))
    AND (kind <> 'transcript' OR app_has_permission('candidates.compensation:read')));
DROP POLICY IF EXISTS note_delete ON note;
CREATE POLICY note_delete ON note FOR DELETE
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read'))
    AND (kind <> 'transcript' OR app_has_permission('candidates.compensation:read')));
DROP POLICY IF EXISTS note_update ON note;
CREATE POLICY note_update ON note FOR UPDATE
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read'))
    AND (kind <> 'transcript' OR app_has_permission('candidates.compensation:read')))
  WITH CHECK (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read'))
    AND (kind <> 'transcript' OR app_has_permission('candidates.compensation:read')));

-- "N sensitive notes hidden" counts the calls hidden for want of salaries too.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_hidden_sensitive_notes(p_subject_type text, p_subject_id text) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT count(*)::integer FROM note
    WHERE tenant_id = app_current_tenant() AND subject_type = p_subject_type AND subject_id = p_subject_id
      AND ((sensitive AND NOT app_has_permission('notes.sensitive:read'))
        OR (kind = 'transcript' AND NOT app_has_permission('candidates.compensation:read')))
$$;
-- +goose StatementEnd

ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100200 ELSE 10000 END);

-- +goose Down
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100000 ELSE 10000 END) NOT VALID;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_hidden_sensitive_notes(p_subject_type text, p_subject_id text) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT count(*)::integer FROM note
    WHERE tenant_id = app_current_tenant() AND subject_type = p_subject_type AND subject_id = p_subject_id
      AND sensitive AND NOT app_has_permission('notes.sensitive:read')
$$;
-- +goose StatementEnd
DROP POLICY IF EXISTS note_update ON note;
CREATE POLICY note_update ON note FOR UPDATE
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read')))
  WITH CHECK (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read')));
DROP POLICY IF EXISTS note_delete ON note;
CREATE POLICY note_delete ON note FOR DELETE
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read')));
DROP POLICY IF EXISTS note_insert ON note;
CREATE POLICY note_insert ON note FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read')));
DROP POLICY IF EXISTS note_select ON note;
CREATE POLICY note_select ON note FOR SELECT
  USING (tenant_id = app_current_tenant() AND (NOT sensitive OR app_has_permission('notes.sensitive:read')));
