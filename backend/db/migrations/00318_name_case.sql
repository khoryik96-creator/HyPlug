-- candidates and contacts (1.224.3): names in normal capitals. A word
-- written all in capitals keeps a capital first letter only ("DANA LIM"
-- becomes "Dana Lim"). Words with a small letter are kept as typed
-- (McDonald, binti), as are single letters, the joiners A/L, A/P, S/O and
-- D/O, and II, III and IV; a capital follows a hyphen, a full stop, or an
-- apostrophe after a single first letter (Mary-Anne, J.R., O'Brien; not
-- Sha'ari). From now on the API saves names this way (Go's platform/
-- personname, the same rule word for word, checked against app_name_case by
-- a test); this tidies the names saved before, so a later save that changes
-- nothing does not count the new capitals as a change. Not a person's edit:
-- no audit entry, and the version is not raised.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app_name_case_word(w text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  result text := '';
  prev text := '';
  ch text;
  seen int := 0;
  letters int := 0;
BEGIN
  IF w = '' OR w <> upper(w) OR w IN ('A/L', 'A/P', 'S/O', 'D/O', 'II', 'III', 'IV') THEN
    RETURN w;
  END IF;
  FOREACH ch IN ARRAY regexp_split_to_array(w, '') LOOP
    IF lower(ch) <> upper(ch) THEN
      letters := letters + 1;
    END IF;
  END LOOP;
  IF letters < 2 THEN
    RETURN w;
  END IF;
  FOREACH ch IN ARRAY regexp_split_to_array(w, '') LOOP
    IF lower(ch) = upper(ch) THEN
      result := result || ch;
    ELSIF seen = 0 OR prev IN ('-', '.') OR (prev IN ('''', '’') AND seen = 1) THEN
      result := result || upper(ch);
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
CREATE FUNCTION app_name_case(name text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  result text := '';
  word text := '';
  ch text;
BEGIN
  IF name IS NULL OR name = '' THEN
    RETURN name;
  END IF;
  FOREACH ch IN ARRAY regexp_split_to_array(name, '') LOOP
    IF ch ~ '^\s$' THEN
      result := result || app_name_case_word(word) || ch;
      word := '';
    ELSE
      word := word || ch;
    END IF;
  END LOOP;
  RETURN result || app_name_case_word(word);
END
$$;
-- +goose StatementEnd

-- Only rows with a word in capitals (two capitals in a row) are looked at.
UPDATE candidate SET first_name = app_name_case(first_name), last_name = app_name_case(last_name)
WHERE (first_name ~ '[[:upper:]]{2}' OR last_name ~ '[[:upper:]]{2}')
  AND (first_name IS DISTINCT FROM app_name_case(first_name) OR last_name IS DISTINCT FROM app_name_case(last_name));

UPDATE contact SET first_name = app_name_case(first_name), last_name = app_name_case(last_name)
WHERE (first_name ~ '[[:upper:]]{2}' OR last_name ~ '[[:upper:]]{2}')
  AND (first_name IS DISTINCT FROM app_name_case(first_name) OR last_name IS DISTINCT FROM app_name_case(last_name));

-- +goose Down
DROP FUNCTION app_name_case(text);
DROP FUNCTION app_name_case_word(text);
