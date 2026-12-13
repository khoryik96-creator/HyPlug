-- One duplicate check for every way a candidate comes in (1.192.0): a CV
-- upload, a spreadsheet import, the careers page and job boards, WhatsApp's
-- and Outlook's Import CV, the LinkedIn companion and Add candidate. The same
-- email (either of a candidate's two, any case) or LinkedIn profile is the
-- same person; the same phone number is the same person only when the names
-- agree too. The same phone with another name makes a new candidate, and the
-- pair is put on a list to review (part 2 shows it).
--
-- candidate_duplicate_review (candidates): the pairs to review. candidate_id
-- is the new candidate, other_id the one already here with the same number;
-- via is the way the new one came in. Ids only: no names or numbers.
--
-- app_candidates_with_phone: the candidates with one of these numbers (as
-- their phone or their alternate one), across the company and whoever may
-- see them, with their names, so the app can tell whether the names agree.
-- SECURITY DEFINER, like app_candidate_with_email (00238): it looks past the
-- candidate scope, in the current company only; the app names a candidate
-- only to a user who may see them. Candidates in the Bin are left out.
--
-- app_candidate_with_linkedin_except: app_candidate_with_linkedin (00263),
-- leaving out the candidate being checked (an imported LinkedIn PDF's own
-- new candidate already has its profile).
--
-- cv_import_item (intake): who sent an imported file, when it came from a
-- WhatsApp chat or an email: their name and number or address. When the name
-- agrees with the CV's, the number or address counts as the candidate's (it
-- is checked, and fills an empty phone or email). Kept only until the file
-- is read.
--
-- Part 2: Candidates › Possible duplicates, and merges undone for 30 days.
--
-- candidate_not_duplicate (candidates): a pair someone said is not the same
-- person (candidate_id < other_id), so it never comes back on the list.
--
-- candidate_merge (candidates): a merge that can still be undone. The
-- duplicate is no longer deleted at the merge: its row stays, hidden as the
-- Bin hides a record (binned_at, with no Bin entry, so the Bin never lists
-- it), with what stayed with it (its salary when the kept candidate had one,
-- its work history...) in their own tables as before, salary behind its own
-- permission. The merge keeps the kept candidate's profile before and after
-- (to put back the empty fields it filled, never a salary), the ids of the
-- candidates module's rows that moved, and what each other module moved, as
-- that module reads it back (moved). undo_until is 30 days after: the upkeep
-- then deletes the duplicate for good (candidate_merges_expired finds them in
-- every company). The duplicate's deletion takes the merge with it.
--
-- app_move_candidate_notes / app_move_candidate_reference_files_noted: as
-- app_move_subject_notes (00232) and app_move_candidate_reference_files
-- (00270), returning the ids moved, and moving only p_only when given (an
-- undo puts back what the merge moved, sensitive notes and files too).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE candidate_duplicate_review (
  id           text PRIMARY KEY DEFAULT new_id('cdr') CHECK (id ~ '^cdr_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  candidate_id text NOT NULL,
  other_id     text NOT NULL,
  reason       text NOT NULL CHECK (reason IN ('same_phone')),
  via          text NOT NULL CHECK (via IN ('cv_import', 'careers', 'add_candidate', 'spreadsheet')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (candidate_id <> other_id),
  UNIQUE (tenant_id, candidate_id, other_id),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, other_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX candidate_duplicate_review_other_idx ON candidate_duplicate_review (tenant_id, other_id);
ALTER TABLE candidate_duplicate_review ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON candidate_duplicate_review
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
-- As every table about a candidate (00035): a pair is seen only by who may see both.
CREATE POLICY candidate_scope ON candidate_duplicate_review AS RESTRICTIVE FOR SELECT
  USING (app_sees_candidate(candidate_id) AND app_sees_candidate(other_id));

CREATE FUNCTION app_candidates_with_phone(p_phones text[], p_self text)
  RETURNS TABLE (id text, first_name text, last_name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id, c.first_name, c.last_name FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL AND c.id <> p_self
      AND (c.phone = ANY (p_phones) OR c.alt_phone = ANY (p_phones))
    ORDER BY c.id LIMIT 20
$$;
REVOKE ALL ON FUNCTION app_candidates_with_phone(text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidates_with_phone(text[], text) TO hiringplug_app;

CREATE FUNCTION app_candidate_with_linkedin_except(p_url text, p_self text) RETURNS TABLE (id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL AND c.linkedin_url IS NOT NULL AND c.id <> p_self
      AND (lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(p_url, '/'))
           OR app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_url))
    ORDER BY c.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION app_candidate_with_linkedin_except(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidate_with_linkedin_except(text, text) TO hiringplug_app;

ALTER TABLE cv_import_item
  ADD COLUMN sender_name  text CHECK (length(sender_name) BETWEEN 1 AND 200),
  ADD COLUMN sender_phone text CHECK (length(sender_phone) BETWEEN 1 AND 40),
  ADD COLUMN sender_email text CHECK (length(sender_email) BETWEEN 3 AND 320);

CREATE TABLE candidate_not_duplicate (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  candidate_id text NOT NULL,
  other_id     text NOT NULL,
  decided_by   text NOT NULL,
  decided_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, candidate_id, other_id),
  CHECK (candidate_id < other_id),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, other_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX candidate_not_duplicate_other_idx ON candidate_not_duplicate (tenant_id, other_id);
ALTER TABLE candidate_not_duplicate ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON candidate_not_duplicate
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON candidate_not_duplicate AS RESTRICTIVE FOR SELECT
  USING (app_sees_candidate(candidate_id) AND app_sees_candidate(other_id));

CREATE TABLE candidate_merge (
  id           text PRIMARY KEY DEFAULT new_id('cmg') CHECK (id ~ '^cmg_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  kept_id      text NOT NULL,
  duplicate_id text NOT NULL,
  kept_before  jsonb NOT NULL,
  kept_after   jsonb NOT NULL,
  filled       text[] NOT NULL DEFAULT '{}',
  own          jsonb NOT NULL DEFAULT '{}'::jsonb,
  moved        jsonb NOT NULL DEFAULT '{}'::jsonb,
  merged_by    text NOT NULL,
  merged_at    timestamptz NOT NULL DEFAULT now(),
  undo_until   timestamptz NOT NULL,
  CHECK (kept_id <> duplicate_id),
  UNIQUE (tenant_id, duplicate_id),
  -- No key on kept_id: the kept candidate deleted for good (the Bin) leaves
  -- the merge for the upkeep, which still deletes the duplicate.
  FOREIGN KEY (tenant_id, duplicate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX candidate_merge_kept_idx ON candidate_merge (tenant_id, kept_id);
CREATE INDEX candidate_merge_until_idx ON candidate_merge (undo_until);
ALTER TABLE candidate_merge ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON candidate_merge
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON candidate_merge AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(kept_id));

-- Merges whose 30 days are over, in every company, oldest first (the upkeep).
CREATE FUNCTION candidate_merges_expired(p_limit integer) RETURNS TABLE (tenant_id text, id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT m.tenant_id, m.id FROM candidate_merge m WHERE m.undo_until < now() ORDER BY m.undo_until LIMIT p_limit
$$;
REVOKE ALL ON FUNCTION candidate_merges_expired(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION candidate_merges_expired(integer) TO hiringplug_app;

-- +goose StatementBegin
CREATE FUNCTION app_move_candidate_notes(p_from text, p_to text, p_only text[]) RETURNS SETOF text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_has_permission('candidates:merge') THEN
    RAISE EXCEPTION 'not allowed to merge candidates' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY UPDATE note SET subject_id = p_to
    WHERE tenant_id = app_current_tenant() AND subject_type = 'candidate' AND subject_id = p_from
      AND (p_only IS NULL OR id = ANY (p_only))
    RETURNING id;
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_move_candidate_notes(text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_move_candidate_notes(text, text, text[]) TO hiringplug_app;

-- +goose StatementBegin
CREATE FUNCTION app_move_candidate_reference_files_noted(p_from text, p_to text, p_only text[]) RETURNS SETOF text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_has_permission('candidates:merge') THEN
    RAISE EXCEPTION 'not allowed to merge candidates' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY UPDATE document SET candidate_id = p_to
    WHERE tenant_id = app_current_tenant() AND candidate_id = p_from AND source = 'reference'
      AND (p_only IS NULL OR id = ANY (p_only))
    RETURNING id;
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_move_candidate_reference_files_noted(text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_move_candidate_reference_files_noted(text, text, text[]) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS app_move_candidate_reference_files_noted(text, text, text[]);
DROP FUNCTION IF EXISTS app_move_candidate_notes(text, text, text[]);
DROP FUNCTION IF EXISTS candidate_merges_expired(integer);
DROP TABLE IF EXISTS candidate_merge;
DROP TABLE IF EXISTS candidate_not_duplicate;
ALTER TABLE cv_import_item DROP COLUMN IF EXISTS sender_email, DROP COLUMN IF EXISTS sender_phone, DROP COLUMN IF EXISTS sender_name;
DROP FUNCTION IF EXISTS app_candidate_with_linkedin_except(text, text);
DROP FUNCTION IF EXISTS app_candidates_with_phone(text[], text);
DROP TABLE IF EXISTS candidate_duplicate_review;
