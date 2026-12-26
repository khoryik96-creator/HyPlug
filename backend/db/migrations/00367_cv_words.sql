-- +goose Up
-- documents, matching (1.275.1): the words of a CV in which what a job asks
-- for is looked for (possible candidates: the expected scores and their
-- reasons). They were the search's own (cv_search.terms, PostgreSQL's English
-- text search), which takes "excellent" for Excel, "accounting" for accounts,
-- "C#" for C, ".NET" for a net profit, and "HTML/CSS" for one word.
--
-- Here a word counts in all its forms ("reconciled" is "reconciliation", a
-- "trainer" does "training"), but never for another that only looks like it.
-- Both sides go through this function, the CVs and what is looked for in
-- them. A later version that changes it makes the CVs' words again, as below.
-- Committed migrations are never edited (CI enforces this): add a new file.
-- +goose StatementBegin
CREATE FUNCTION app_cv_words(t text) RETURNS tsvector
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
BEGIN
  -- An e-mail or web address says nothing of what they can do.
  t := regexp_replace(t, '[^\s@]+@[^\s@]+\.[[:alpha:]]{2,}|\m(?:https?://|www\.)\S+|\m[[:alnum:].-]+\.(?:com|org|my|sg|io)/\S*', ' ', 'gi');

  -- Names written with signs, each as a word: .NET, C#, C++, B.Sc, R&D and
  -- RnD, S/4HANA, T-SQL, e-invoicing, Hyper-V, A/P, ISO9001, Node.js.
  t := regexp_replace(t, '(^|[^[:alnum:].])\.net\M|\m(asp|vb|ado)\.net\M|\mdot ?net\M', '\1\2 dotnet', 'gi');
  t := regexp_replace(t, '\m([[:alpha:]])#', '\1sharp', 'g');
  t := regexp_replace(t, '\m([[:alpha:]])\+\+', '\1plusplus', 'g');
  t := regexp_replace(t, '[''’‘`´]s\M', '', 'gi');
  t := regexp_replace(t, '[''’‘`´]', '', 'g');
  t := regexp_replace(t, '\m([[:alpha:]])\.(?=[[:alpha:]]{1,4}\M)|\m([[:alpha:]]{2})\.(?=[[:alpha:]]\M)', '\1\2', 'g');
  t := regexp_replace(t, '\m([[:alpha:]]{1,2})(?:&| & )([[:alpha:]])\M|\m([[:alpha:]])(?:&| & )([[:alpha:]]{2})\M|\m([A-Z])n([A-Z])\M', '\1\3\5and\2\4\6', 'g');
  t := regexp_replace(t, '\ms/?4[ /-]?hana\M', 's4hana', 'gi');
  t := regexp_replace(t, '\m([[:alpha:]])-(?=[[:alpha:]])|\m([[:alpha:]]{3,})-(?=[[:alpha:]]\M)|\m([[:alpha:]])/(?=[[:alpha:]]\M)', '\1\2\3', 'g');
  t := regexp_replace(t, '([[:alpha:]]{3})\.?(?=[0-9]|js\M)', '\1 ', 'gi');
  -- IT is not "it", and Go (the language) not "go".
  t := regexp_replace(t, '\mIT\M', 'infotech', 'g');
  t := regexp_replace(t, '\mgo[- ]to[- ]market\M', 'gotomarket', 'gi');
  t := regexp_replace(t, '\mgo[- ]?live\M', 'golive', 'gi');
  t := regexp_replace(t, '\m(?:go|goes|going)\M', ' ', 'g');

  -- All other signs stand between words ("Payable/Receivable", "month-end").
  t := lower(regexp_replace(' ' || t || ' ', '[^[:alnum:]]+', ' ', 'g'));

  -- One word, however it is written.
  t := replace(replace(replace(t, ' information technology ', ' infotech '), ' human resources ', ' hr '), ' human resource ', ' hr ');
  t := replace(replace(replace(replace(t, 'isation', 'ization'), 'licenc', 'licens'), ' programme', ' program'), ' centre', ' center');
  t := regexp_replace(t, '\m(organ|util|optim|special|summar|standard|priorit|custom|recogn|minim|maxim|digit|final|modern|mobil|visual|central)is(e[drs]?|ers|ing)\M', '\1iz\2', 'g');
  t := regexp_replace(t, '\m(?:(account)(?:ancy|ants?)|(market)(?:ed|ers?)|(engineer)(?:s|ed)?|(program)(?:mers?|med)|(consult)(?:ants?|ancy)|(commission)ed|(audit|edit|inspect|instruct|teach|train|driv|writ|weld|clean|buy|plann|supervis|advis|counsell)[eo]rs?)\M', '\1\2\3\4\5\6\7ing', 'g');
  t := regexp_replace(t, '\m(financ|influenc|experienc|enhanc|advanc|balanc|enabl|prevent|represent|administrat|approv|renew|apprais)(?:es?|s|ive|als?)?\M', '\1ing', 'g');
  t := regexp_replace(t, '\manaly(?:s[ei]s|sts?|[sz](?:ed?|es|ing))\M', 'analysis', 'g');
  t := regexp_replace(t, '\mreconcil(?:ed?|es|ing)\M', 'reconciliation', 'g');
  t := replace(replace(t, ' taxation ', ' tax '), ' certified ', ' certification ');

  -- Words that English stemming takes for a form of another ("accounting" of
  -- account, "digital" of digit, "receivable" of receive) stay themselves: a
  -- 0 is added, and a word with a digit in it is never stemmed. Their
  -- plurals and adverbs ("entities", "independently") are the same word.
  t := regexp_replace(t, '\m(?:accounting|marketing|engineering|programm?ing|commissioning|conditioning|catering|information|succession|corporate|incoming|united|goods|customs|securities|closely|highly|timely|directly|excel(?:s|led)|(?:relation|projection|production|designation|customer|officer|associate|mobile)s?)\M', '\&0', 'g');
  t := replace(replace(replace(t, 'ities ', 'ity '), 'ncies ', 'ncy '), 'nesses ', 'ness ');
  t := replace(replace(replace(replace(t, 'ability ', 'able '), 'ibility ', 'ible '), 'creativity ', 'creative '), 'productivity ', 'productive ');
  t := regexp_replace(t, '\m[a-z]{2,}(?:ity|[^e]al|[^m]ent|[ae]nc[ey]|ant|[st]ive|ic|ness|ism|[ai]ble|ous|ful)(?:s|ly)?\M', '\&0', 'g');
  t := replace(replace(t, 's0 ', '0 '), 'ly0 ', '0 ');

  RETURN to_tsvector('pg_catalog.english', t);
END
$$;
-- +goose StatementEnd

ALTER TABLE cv_search ADD COLUMN words tsvector NOT NULL DEFAULT '';
UPDATE cv_search s SET words = app_cv_words(d.extracted_text)
  FROM document d WHERE d.id = s.document_id AND d.extracted_text IS NOT NULL;
ALTER TABLE cv_search ALTER COLUMN words DROP DEFAULT;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cv_search_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM cv_search WHERE document_id = NEW.id;
  IF NEW.binned_at IS NULL AND NEW.source NOT IN ('formatted', 'reference')
     AND NEW.status = 'extracted' AND NEW.extracted_text IS NOT NULL THEN
    INSERT INTO cv_search (document_id, tenant_id, candidate_id, terms, words)
    VALUES (NEW.id, NEW.tenant_id, NEW.candidate_id, to_tsvector('english', NEW.extracted_text), app_cv_words(NEW.extracted_text));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

-- Lists of what a job asks for that 1.275.0 kept wrongly: "NET Core" lost its
-- full stop, and an automatic check listed from the first 8,000 characters of
-- a longer job (the next check lists it again, from all of it).
UPDATE talent_search
   SET key_requirements = ARRAY(SELECT regexp_replace(item, '^NET\M', '.NET') FROM unnest(key_requirements) WITH ORDINALITY AS u(item, n) ORDER BY n)
 WHERE EXISTS (SELECT 1 FROM unnest(key_requirements) AS item WHERE item ~ '^NET\M');
UPDATE talent_search t SET key_requirements = '{}'
 WHERE cardinality(key_requirements) > 0 AND length(jd) > 8000
   AND EXISTS (SELECT 1 FROM match_pair_check c WHERE c.search_id = t.id AND c.automatic);

-- Learned again within the hour, from the words as they are compared now.
UPDATE match_learning SET due_at = now();

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cv_search_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM cv_search WHERE document_id = NEW.id;
  IF NEW.binned_at IS NULL AND NEW.source NOT IN ('formatted', 'reference')
     AND NEW.status = 'extracted' AND NEW.extracted_text IS NOT NULL THEN
    INSERT INTO cv_search (document_id, tenant_id, candidate_id, terms)
    VALUES (NEW.id, NEW.tenant_id, NEW.candidate_id, to_tsvector('english', NEW.extracted_text));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
ALTER TABLE cv_search DROP COLUMN IF EXISTS words;
DROP FUNCTION IF EXISTS app_cv_words(text);
