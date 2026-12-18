-- candidates and contacts (1.224.3): names in normal capitals. A word
-- written all in capitals keeps a capital first letter only ("DANA LIM"
-- becomes "Dana Lim"). Words with a small letter are kept as typed
-- (McDonald, binti), as are single letters, the joiners A/L, A/P, S/O and
-- D/O, and II, III and IV; a capital follows a hyphen, a full stop, or an
-- apostrophe after a single first letter (Mary-Anne, J.R., O'Brien; not
-- Sha'ari). From now on the API saves names this way (Go's platform/
-- personname, the same rule word for word, checked against app_name_case by
-- a test); this tidies the names saved before, so a later save that changes
-- nothing does not count the new capitals as a change. In a name not
-- written all in capitals, a word of two capitals is kept ("CK Tan"). Each
-- change is audited (by the system); the version is not raised.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app_name_case_word(w text, pairs boolean) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  result text := '';
  prev text := '';
  ch text;
  chars text[];
  n int;
  seen int := 0;
  letters int := 0;
BEGIN
  -- A small letter as Go's unicode.IsLower sees one: ß counts (upper('ß') is 'ß').
  IF w = '' OR w ~ '[[:lower:]]' OR w IN ('A/L', 'A/P', 'S/O', 'D/O', 'II', 'III', 'IV') THEN
    RETURN w;
  END IF;
  FOREACH ch IN ARRAY regexp_split_to_array(w, '') LOOP
    IF lower(ch) <> upper(ch) THEN
      letters := letters + 1;
    END IF;
  END LOOP;
  -- In a name not all in capitals, two capitals were meant ("CK Tan", "(HR)").
  IF letters < 2 OR (letters = 2 AND pairs) THEN
    RETURN w;
  END IF;
  chars := regexp_split_to_array(w, '');
  n := array_length(chars, 1);
  FOR i IN 1 .. n LOOP
    ch := chars[i];
    IF lower(ch) = upper(ch) THEN
      result := result || ch;
    ELSIF seen = 0 OR prev IN ('-', '.') OR (prev IN ('''', '’') AND seen = 1) THEN
      result := result || upper(ch);
      seen := seen + 1;
    ELSIF ch = 'Σ' AND (i = n OR lower(chars[i + 1]) = upper(chars[i + 1])) THEN
      -- A Greek word ends in the final sigma ("Παπας", not "Παπασ").
      result := result || 'ς';
      seen := seen + 1;
    ELSE
      result := result || lower(ch);
      seen := seen + 1;
    END IF;
    prev := ch;
  END LOOP;
  RETURN result;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
-- name tidied as part of whole (the first and last name together; the name
-- itself when not given), as Go's personname.TidyIn.
CREATE FUNCTION app_name_case(name text, whole text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  result text := '';
  word text := '';
  ch text;
  pairs boolean := coalesce(whole, name) ~ '[[:lower:]]';
BEGIN
  IF name IS NULL OR name = '' THEN
    RETURN name;
  END IF;
  FOREACH ch IN ARRAY regexp_split_to_array(name, '') LOOP
    -- The spaces Go's unicode.IsSpace splits at: the no-break ones too (\s leaves them out).
    IF ch ~ '^[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$' THEN
      result := result || app_name_case_word(word, pairs) || ch;
      word := '';
    ELSE
      word := word || ch;
    END IF;
  END LOOP;
  RETURN result || app_name_case_word(word, pairs);
END
$$;
-- +goose StatementEnd

-- Only rows with a word in capitals (two capitals in a row) are looked at.
-- Each changed name gets an audit entry by the system, from and to, as an
-- edit does: who had their name changed, and what it was, can be seen and
-- put back.
WITH before AS (
  SELECT id, first_name, last_name, first_name || ' ' || last_name AS whole FROM candidate
  WHERE first_name ~ '[[:upper:]]{2}' OR last_name ~ '[[:upper:]]{2}'
), changed AS (
  UPDATE candidate c SET first_name = app_name_case(b.first_name, b.whole), last_name = app_name_case(b.last_name, b.whole)
  FROM before b
  WHERE c.id = b.id
    AND (b.first_name IS DISTINCT FROM app_name_case(b.first_name, b.whole)
      OR b.last_name IS DISTINCT FROM app_name_case(b.last_name, b.whole))
  RETURNING c.tenant_id, c.id, b.first_name AS old_first, b.last_name AS old_last, c.first_name, c.last_name
)
INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes)
SELECT tenant_id, 'system', 'candidate.updated', 'candidate', id, jsonb_strip_nulls(jsonb_build_object(
  'firstName', CASE WHEN old_first IS DISTINCT FROM first_name THEN jsonb_build_object('from', old_first, 'to', first_name) END,
  'lastName', CASE WHEN old_last IS DISTINCT FROM last_name THEN jsonb_build_object('from', old_last, 'to', last_name) END))
FROM changed;

WITH before AS (
  SELECT id, first_name, last_name, first_name || ' ' || last_name AS whole FROM contact
  WHERE first_name ~ '[[:upper:]]{2}' OR last_name ~ '[[:upper:]]{2}'
), changed AS (
  UPDATE contact c SET first_name = app_name_case(b.first_name, b.whole), last_name = app_name_case(b.last_name, b.whole)
  FROM before b
  WHERE c.id = b.id
    AND (b.first_name IS DISTINCT FROM app_name_case(b.first_name, b.whole)
      OR b.last_name IS DISTINCT FROM app_name_case(b.last_name, b.whole))
  RETURNING c.tenant_id, c.id, b.first_name AS old_first, b.last_name AS old_last, c.first_name, c.last_name
)
INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes)
SELECT tenant_id, 'system', 'contact.updated', 'contact', id, jsonb_strip_nulls(jsonb_build_object(
  'firstName', CASE WHEN old_first IS DISTINCT FROM first_name THEN jsonb_build_object('from', old_first, 'to', first_name) END,
  'lastName', CASE WHEN old_last IS DISTINCT FROM last_name THEN jsonb_build_object('from', old_last, 'to', last_name) END))
FROM changed;

-- +goose Down
DROP FUNCTION app_name_case(text, text);
DROP FUNCTION app_name_case_word(text, boolean);
