-- +goose Up
-- notes (1.66.0): merging two candidates moves all the duplicate's notes,
-- sensitive notes and kept calls included, even when the person merging may
-- not read them (a role may merge without seeing salaries): otherwise they
-- stayed on the duplicate and were deleted with it. As for companies and
-- contacts (00164), only with the permission to merge.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_move_subject_notes(p_subject_type text, p_from text, p_to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_subject_type NOT IN ('candidate', 'company', 'contact') OR NOT app_has_permission(
       CASE p_subject_type WHEN 'candidate' THEN 'candidates:merge' WHEN 'company' THEN 'companies:merge' ELSE 'contacts:merge' END) THEN
    RAISE EXCEPTION 'not allowed to merge %', p_subject_type USING ERRCODE = '42501';
  END IF;
  UPDATE note SET subject_id = p_to
  WHERE tenant_id = app_current_tenant() AND subject_type = p_subject_type AND subject_id = p_from;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_move_subject_notes(p_subject_type text, p_from text, p_to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_subject_type NOT IN ('company', 'contact') OR NOT app_has_permission(
       CASE p_subject_type WHEN 'company' THEN 'companies:merge' ELSE 'contacts:merge' END) THEN
    RAISE EXCEPTION 'not allowed to merge %', p_subject_type USING ERRCODE = '42501';
  END IF;
  UPDATE note SET subject_id = p_to
  WHERE tenant_id = app_current_tenant() AND subject_type = p_subject_type AND subject_id = p_from;
END $$;
-- +goose StatementEnd
