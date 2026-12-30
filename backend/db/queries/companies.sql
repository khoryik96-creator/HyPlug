-- Queries owned by the companies module. Run inside a tenant-scoped
-- transaction: row-level security limits every query to the current tenant.

-- name: InsertCompany :one
INSERT INTO company (
  tenant_id, name, type, category, website, linkedin_url, industry, size, phone, address, city, country,
  registration_number, about, created_by, owner_id
) VALUES (
  app_current_tenant(), @name, @type, sqlc.narg(category), sqlc.narg(website), sqlc.narg(linkedin_url), sqlc.narg(industry), sqlc.narg(size),
  sqlc.narg(phone), sqlc.narg(address), sqlc.narg(city), sqlc.narg(country),
  sqlc.narg(registration_number), sqlc.narg(about), app_current_user(), sqlc.narg(owner_id)
)
RETURNING *;

-- name: GetCompany :one
SELECT * FROM company WHERE id = @id;

-- name: CompanyExists :one
SELECT EXISTS (SELECT 1 FROM company WHERE id = @id);

-- name: FindCompanyIDByName :one
SELECT id FROM company WHERE name_key = app_normalize_text(@name::text);

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateCompany :one
UPDATE company SET
  name = @name,
  type = @type,
  category = sqlc.narg(category),
  website = sqlc.narg(website),
  linkedin_url = sqlc.narg(linkedin_url),
  industry = sqlc.narg(industry),
  size = sqlc.narg(size),
  phone = sqlc.narg(phone),
  address = sqlc.narg(address),
  city = sqlc.narg(city),
  country = sqlc.narg(country),
  registration_number = sqlc.narg(registration_number),
  about = sqlc.narg(about),
  version = version + 1,
  updated_at = now(),
  touched_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Gives the company to another user (or to nobody); the version moves.
-- name: SetCompanyOwner :one
UPDATE company SET owner_id = sqlc.narg(owner_id), version = version + 1, updated_at = now()
WHERE id = @id
RETURNING *;

-- A merge: the company kept takes the duplicate's owner when it has none.
-- name: FillCompanyOwner :exec
UPDATE company SET owner_id = @owner_id WHERE id = @id AND owner_id IS NULL;

-- Newest first, keyset pagination on id (IDs sort by creation time). With
-- @owners (even empty), only those these users own, and with @no_owner also
-- those nobody owns.
-- name: ListCompanies :many
SELECT id, name, type, category, industry, city, country, website, linkedin_url, updated_at, touched_at, owner_id
FROM company
WHERE (sqlc.narg(cursor)::text IS NULL OR id < sqlc.narg(cursor)::text)
  AND (sqlc.narg(owners)::text[] IS NULL OR owner_id = ANY (sqlc.narg(owners)::text[])
       OR (sqlc.arg(no_owner)::boolean AND owner_id IS NULL))
  AND (sqlc.narg(type)::text IS NULL OR type = sqlc.narg(type)::text)
  AND (sqlc.narg(category)::text IS NULL OR category = sqlc.narg(category)::text)
  AND (sqlc.narg(in_ids)::text[] IS NULL OR id = ANY (sqlc.narg(in_ids)::text[])) -- a folder's, or those hiring elsewhere
  AND NOT EXISTS (SELECT 1 FROM unnest(sqlc.narg(not_ids)::text[]) AS x WHERE x = company.id) -- those in touch lately (quiet for)
  AND (sqlc.narg(untouched_since)::timestamptz IS NULL OR touched_at < sqlc.narg(untouched_since)::timestamptz) -- stale
  -- The page's name is letters, digits, _ and - only (the contract), so it is safe in the pattern.
  AND (sqlc.narg(linkedin_company)::text IS NULL
       OR linkedin_url ~* ('^https://www\.linkedin\.com/company/' || sqlc.narg(linkedin_company)::text || '(/|$)'))
  AND (sqlc.narg(query)::text IS NULL
       OR search_text LIKE ALL (app_search_patterns(sqlc.narg(query)::text))
       OR phone_digits LIKE '%' || app_phone_key(sqlc.narg(query)::text) || '%')
  -- A boolean search (boolsearch's query for to_tsquery).
  -- The expression of company_search_doc_idx (00116), so the index answers.
  AND (sqlc.narg(tsquery)::text IS NULL
       OR app_search_doc(name, website, industry, industry_terms, industry_hint, city, about) @@ to_tsquery('english', sqlc.narg(tsquery)::text))
-- Sorted by a column (CompanySort; newest: by id), empty values last; a sorted list pages by position (row_offset).
ORDER BY CASE WHEN @sort::text = 'name' THEN lower(name) END ASC,
  CASE WHEN @sort::text = 'name_desc' THEN lower(name) END DESC,
  CASE WHEN @sort::text = 'category' THEN category END ASC NULLS LAST,
  CASE WHEN @sort::text = 'category_desc' THEN category END DESC NULLS LAST,
  CASE WHEN @sort::text = 'type' THEN type END ASC,
  CASE WHEN @sort::text = 'type_desc' THEN type END DESC,
  CASE WHEN @sort::text = 'industry' THEN nullif(lower(industry), '') END ASC NULLS LAST,
  CASE WHEN @sort::text = 'industry_desc' THEN nullif(lower(industry), '') END DESC NULLS LAST,
  CASE WHEN @sort::text = 'city' THEN nullif(lower(city), '') END ASC NULLS LAST,
  CASE WHEN @sort::text = 'city_desc' THEN nullif(lower(city), '') END DESC NULLS LAST,
  id DESC
OFFSET @row_offset LIMIT @row_limit;

-- name: CompanyNames :many
SELECT id, name FROM company WHERE id = ANY(@ids::text[]);

-- name: CompanyOwner :one
SELECT owner_id FROM company WHERE id = @id;

-- name: CompanyLinkedinPages :many
SELECT id, linkedin_url::text AS linkedin_url FROM company WHERE id = ANY(@ids::text[]) AND linkedin_url IS NOT NULL AND linkedin_url <> '';

-- The categories of these companies (those with one), for Job leads' "your client" (1.170.0).
-- name: CompanyCategories :many
SELECT id, category::text AS category FROM company WHERE id = ANY(@ids::text[]) AND category IS NOT NULL;

-- name: AutofillState :one
SELECT autofill_status, autofill_error, autofill_checked_at, website FROM company WHERE id = @id;

-- name: SetAutofill :exec
UPDATE company SET autofill_status = @autofill_status, autofill_error = sqlc.narg(autofill_error),
  autofill_checked_at = CASE WHEN @autofill_status IN ('done', 'failed') THEN now() ELSE autofill_checked_at END
WHERE id = @id;

-- A company just added: its first reading fills its empty details.
-- name: SetFillEmpty :exec
UPDATE company SET autofill_fill_empty = @fill_empty, autofill_name_guessed = @name_guessed WHERE id = @id;

-- A new reading replaces the suggestions still waiting.
-- name: ClearSuggestions :exec
DELETE FROM company_suggestion WHERE company_id = @company_id AND status = 'pending';

-- name: InsertSuggestion :exec
INSERT INTO company_suggestion (tenant_id, company_id, field, value, source)
VALUES (app_current_tenant(), @company_id, @field, @value, @source);

-- name: PendingSuggestions :many
SELECT * FROM company_suggestion WHERE company_id = @company_id AND status = 'pending' ORDER BY id;

-- name: GetSuggestion :one
SELECT * FROM company_suggestion WHERE id = @id AND company_id = @company_id;

-- name: DecideSuggestion :exec
UPDATE company_suggestion SET status = @status WHERE id = @id;

-- name: CompanyWebsite :one
SELECT coalesce(website, '')::text FROM company WHERE id = @id;

-- name: CompanyLinkedin :one
SELECT coalesce(linkedin_url, '')::text FROM company WHERE id = @id;

-- For each word of a job search (numbered as app_search_words numbers them),
-- the companies whose name or website has it: "n:companyId".
-- name: CompanyWordHits :many
SELECT (w.n::text || ':' || c.id)::text AS hit
FROM app_search_words(@query::text) w
JOIN company c ON strpos(c.search_text, w.word) > 0
LIMIT 5000;

-- A client's benefits and pre-offer process (JSON arrays; see the migration).
-- name: GetCompanyBenefits :one
SELECT benefits, pre_offer, grades, version, updated_at FROM company_benefits WHERE company_id = @company_id;

-- The first save (nothing is saved yet, or someone saved first: no row).
-- name: InsertCompanyBenefits :one
INSERT INTO company_benefits (tenant_id, company_id, benefits, pre_offer, grades, updated_by)
VALUES (app_current_tenant(), @company_id, @benefits, @pre_offer, @grades, app_current_user())
ON CONFLICT (tenant_id, company_id) DO NOTHING
RETURNING version, updated_at;

-- name: UpdateCompanyBenefits :one
UPDATE company_benefits
SET benefits = @benefits, pre_offer = @pre_offer, grades = @grades, version = version + 1, updated_by = app_current_user(), updated_at = now()
WHERE company_id = @company_id AND version = @expected_version
RETURNING version, updated_at;

-- A client's terms of business.
-- name: GetCompanyTerms :one
SELECT tiers, salary_currency, signed_on, notes, version, updated_at
FROM company_terms WHERE company_id = @company_id;

-- Every company with rates saved, and every client without any, by name (1.301.0).
-- name: EveryCompanyTerms :many
SELECT c.id, c.name, c.type, c.owner_id, coalesce(t.tiers, '[]')::jsonb AS tiers,
       coalesce(t.salary_currency, 'MYR')::text AS salary_currency, t.signed_on
FROM company c
LEFT JOIN company_terms t ON t.tenant_id = c.tenant_id AND t.company_id = c.id
WHERE c.type = 'client' OR jsonb_array_length(t.tiers) > 0
ORDER BY lower(c.name), c.id;

-- The first save (no row yet; none returned when someone saved first).
-- name: InsertCompanyTerms :one
INSERT INTO company_terms (tenant_id, company_id, tiers, salary_currency, signed_on, notes, updated_by)
VALUES (app_current_tenant(), @company_id, @tiers, @salary_currency, sqlc.narg(signed_on), sqlc.narg(notes), app_current_user())
ON CONFLICT (tenant_id, company_id) DO NOTHING
RETURNING version, updated_at;

-- name: UpdateCompanyTerms :one
UPDATE company_terms
SET tiers = @tiers, salary_currency = @salary_currency, signed_on = sqlc.narg(signed_on), notes = sqlc.narg(notes),
    version = version + 1, updated_by = app_current_user(), updated_at = now()
WHERE company_id = @company_id AND version = @expected_version
RETURNING version, updated_at;

-- Documents kept with a client's terms or benefits, oldest first.
-- name: ListCompanyDocuments :many
SELECT * FROM company_document WHERE company_id = @company_id ORDER BY created_at, id;

-- name: InsertCompanyDocument :one
INSERT INTO company_document (tenant_id, company_id, section, file_name, content_type, size_bytes, storage_key, created_by)
VALUES (app_current_tenant(), @company_id, @section, @file_name, @content_type, @size_bytes, @storage_key, app_current_user())
RETURNING *;

-- name: GetCompanyDocument :one
SELECT * FROM company_document WHERE id = @id AND company_id = @company_id;

-- A document of the company with this name and size: the same file, kept already.
-- name: SameCompanyDocument :one
SELECT id FROM company_document WHERE company_id = @company_id AND file_name = @file_name AND size_bytes = @size_bytes ORDER BY id LIMIT 1;

-- What JobAdder has of a company HyPlug has, in what is empty only
-- (1.271.0). Not touched_at: nobody did anything with it.
-- name: FillImportedCompany :exec
UPDATE company SET
  category = coalesce(category, sqlc.narg(category)), website = coalesce(website, sqlc.narg(website)),
  linkedin_url = coalesce(linkedin_url, sqlc.narg(linkedin_url)), size = coalesce(size, sqlc.narg(size)),
  phone = coalesce(phone, sqlc.narg(phone)), address = coalesce(address, sqlc.narg(address)),
  city = coalesce(city, sqlc.narg(city)), country = coalesce(country, sqlc.narg(country)),
  about = coalesce(about, sqlc.narg(about)), version = version + 1, updated_at = now()
WHERE id = @id;

-- name: DeleteCompanyDocument :one
DELETE FROM company_document WHERE id = @id AND company_id = @company_id RETURNING storage_key;

-- name: LegacyIndustries :many
SELECT id, industry::text FROM company WHERE industry IS NOT NULL;
-- The words of a company's industries and subindustries, for its search.
-- name: SetIndustryTerms :exec
UPDATE company c SET industry_terms = nullif(v.terms, '')
FROM (SELECT unnest(@ids::text[]) AS id, unnest(@terms::text[]) AS terms) v
WHERE c.id = v.id AND c.industry_terms IS DISTINCT FROM nullif(v.terms, '');
-- name: ClearIndustryTermsExcept :exec
UPDATE company SET industry_terms = NULL WHERE industry_terms IS NOT NULL AND id <> ALL(@ids::text[]);
-- name: SetIndustrySummary :exec
UPDATE company SET industry = sqlc.narg(industry), version = version + 1, updated_at = now()
WHERE id = @id AND industry IS DISTINCT FROM sqlc.narg(industry);
-- Many at once, after an industry is renamed, moved or replaced.
-- name: SetIndustrySummaries :exec
UPDATE company r SET industry = v.industry, version = r.version + 1, updated_at = now()
FROM (SELECT unnest(@ids::text[]) AS id, unnest(@industries::text[]) AS industry) v
WHERE r.id = v.id AND r.industry IS DISTINCT FROM v.industry;
-- name: IndustryEmployerID :one
SELECT id FROM company WHERE name_key = app_normalize_text(@name::text);
-- name: TouchCompany :one
UPDATE company SET version = version + 1, updated_at = now(), touched_at = now() WHERE id = @id AND version = @expected_version RETURNING *;

-- How many companies are in a category (Settings refuses to remove one in use).
-- name: CountCompaniesInCategory :one
SELECT count(*) FROM company WHERE category = @category;

-- name: SetIndustryHint :exec
UPDATE company SET industry_hint = sqlc.narg(industry_hint) WHERE id = @id;

-- name: InsertIndustryPick :one
INSERT INTO company_industry_pick (tenant_id, company_id)
VALUES (app_current_tenant(), @company_id)
RETURNING id;

-- The AI's answer, once (a repeated delivery changes nothing).
-- name: SaveIndustryPick :one
UPDATE company_industry_pick
SET status = @status, choice_id = sqlc.narg(choice_id), error = sqlc.narg(error), model = sqlc.narg(model),
    input_tokens = @input_tokens, output_tokens = @output_tokens
WHERE id = @id AND status = 'queued'
RETURNING company_id;

-- name: SetIndustryPickSince :exec
UPDATE company SET industry_pick_since = sqlc.narg(since) WHERE id = @id;

-- The Bin (bin module): a binned company is hidden by the database; these run with app.show_binned on.
-- name: BinCompany :one
UPDATE company SET binned_at = now() WHERE id = @id AND binned_at IS NULL RETURNING name;

-- name: RestoreCompany :execrows
UPDATE company SET binned_at = NULL WHERE id = @id AND binned_at IS NOT NULL;

-- name: PurgeCompany :many
WITH docs AS (DELETE FROM company_document WHERE company_id = @id
               AND EXISTS (SELECT 1 FROM company WHERE id = @id AND binned_at IS NOT NULL) RETURNING storage_key),
     gone AS (DELETE FROM company WHERE id = @id AND binned_at IS NOT NULL RETURNING id)
SELECT storage_key FROM docs WHERE EXISTS (SELECT 1 FROM gone);

-- name: CompanyLabel :one
SELECT name FROM company WHERE id = @id;

-- Possible duplicates of a company: the same website, LinkedIn page or name
-- without its legal form, or a name much like it. Newest first.
-- name: SimilarCompanies :many
SELECT c.id, c.name, c.city, c.website, c.industry,
       coalesce(c.site_key = me.site_key, false)::boolean AS same_website,
       coalesce(lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(me.linkedin_url, '/')), false)::boolean AS same_linkedin,
       (me.name_core <> '' AND (c.name_core = me.name_core OR similarity(c.name_core, me.name_core) >= 0.6))::boolean AS similar_name
FROM company c, (SELECT x.site_key, x.linkedin_url, x.name_core FROM company x WHERE x.id = @id) me
WHERE c.id <> @id
  AND (c.site_key = me.site_key
       OR lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(me.linkedin_url, '/'))
       OR (me.name_core <> '' AND (c.name_core = me.name_core OR similarity(c.name_core, me.name_core) >= 0.6)))
ORDER BY c.id DESC
LIMIT 20;

-- The threshold of the % operator for CompaniesNamedLike, for the rest of
-- the transaction only.
-- name: SetNamedLikeThreshold :exec
SELECT set_config('pg_trgm.similarity_threshold', '0.6', true);

-- Companies whose name is the same as a name (a lead's company) once its
-- legal form is set aside, or much like it, as SimilarCompanies decides.
-- The same names first, then the most similar. None when only a legal form
-- is left. % at SetNamedLikeThreshold's 0.6 is SimilarCompanies' rule
-- (similarity >= 0.6) and, unlike similarity() in the WHERE, lets the trigram
-- index on name_core be used under row-level security; similarity() only orders.
-- name: CompaniesNamedLike :many
SELECT c.id, c.name, c.city, c.website, c.linkedin_url, c.industry,
       (c.name_core = me.core)::boolean AS same_name
FROM company c, (SELECT app_company_name_core(@name::text) AS core) me
WHERE me.core <> ''
  AND (c.name_core = me.core OR c.name_core % me.core)
ORDER BY (c.name_core = me.core) DESC, similarity(c.name_core, me.core) DESC, c.id DESC
LIMIT 5;

-- The companies of these names once their legal form is set aside ("Maju
-- Foods" is "Maju Foods Sdn Bhd"), by the name asked for: the one last
-- touched when several are named so.
-- name: CompaniesOfNames :many
SELECT DISTINCT ON (w.asked) w.asked::text AS asked, c.id
FROM (SELECT n AS asked, app_company_name_core(n) AS core FROM unnest(@names::text[]) AS n) w
JOIN company c ON c.name_core = w.core
WHERE w.core <> ''
ORDER BY w.asked, c.touched_at DESC, c.id;

-- Every group of companies sharing a website, a LinkedIn page or a name
-- without its legal form (the Possible duplicates list).
-- name: CompanyDuplicateGroups :many
SELECT kind::text AS kind, ids::text[] AS ids FROM (
  SELECT 'similar_name' AS kind, array_agg(id ORDER BY id) AS ids FROM company WHERE name_core <> '' GROUP BY name_core HAVING count(*) > 1
  UNION ALL
  SELECT 'same_website', array_agg(id ORDER BY id) FROM company WHERE site_key IS NOT NULL GROUP BY site_key HAVING count(*) > 1
  UNION ALL
  SELECT 'same_linkedin', array_agg(id ORDER BY id) FROM company WHERE linkedin_url IS NOT NULL
  GROUP BY lower(rtrim(linkedin_url, '/')) HAVING count(*) > 1
) g
ORDER BY ids[cardinality(ids)] DESC
LIMIT 500;

-- Merging duplicates: the duplicate's terms and benefits only if the company kept has none; its documents always.
-- name: MoveTermsIfNone :exec
UPDATE company_terms t SET company_id = @to_id
WHERE t.company_id = @from_id AND NOT EXISTS (SELECT 1 FROM company_terms k WHERE k.company_id = @to_id);

-- name: MoveBenefitsIfNone :exec
UPDATE company_benefits t SET company_id = @to_id
WHERE t.company_id = @from_id AND NOT EXISTS (SELECT 1 FROM company_benefits k WHERE k.company_id = @to_id);

-- name: MoveCompanyDocuments :exec
UPDATE company_document SET company_id = @to_id WHERE company_id = @from_id;

-- The duplicate, once everything has moved (suggestions waiting for it go with it).
-- name: DeleteMergedCompany :execrows
DELETE FROM company WHERE id = @id;

-- The companies of the Possible duplicates list.
-- name: CompanyLookalikes :many
SELECT id, name, city, website, industry FROM company WHERE id = ANY(@ids::text[]);

-- Merging: what is in the Bin moves too (a binned job or contact of the
-- duplicate would otherwise block deleting it).
-- name: ShowBinnedForMerge :exec
SELECT set_config('app.show_binned', 'on', true);

-- Someone did something with the company or one of its people (00206). The
-- row changes at most once a day (see MarkContactTouched).
-- name: MarkCompanyTouched :exec
UPDATE company SET touched_at = now() WHERE id = @id AND touched_at < now() - interval '1 day';

-- How many companies nobody touched since then (the morning email's line).
-- name: CountUntouchedCompanies :one
SELECT count(*)::integer FROM company WHERE touched_at < @since;

-- A company added from Leads (1.172.0).
-- name: SetCompanyMadeFromLeads :exec
UPDATE company SET made_from = 'lead' WHERE id = @id;

-- The companies a user added from Leads since then, newest first (the bell).
-- name: CompaniesFromLeadsSince :many
SELECT id, name, created_at FROM company
 WHERE created_by = @user_id AND made_from = 'lead' AND created_at >= @since
 ORDER BY created_at DESC, id DESC
 LIMIT 50;

-- Imported from JobAdder (1.196.0): the company already here by the
-- duplicate rules' exact keys only, its website's address (site_key), its
-- LinkedIn page (1.271.0) or its name (any case or accents), never a
-- lookalike. Binned ones too: one in the Bin is not used, and no other is
-- made beside it (a company of its name would stop its restore). The website
-- first; then one not in the Bin, its page before its name; then the oldest.
-- name: MatchImportedCompany :one
WITH found AS (
  SELECT id, 1 AS strength, binned_at FROM company WHERE sqlc.narg(website)::text IS NOT NULL AND site_key = app_site_key(sqlc.narg(website)::text)
  UNION ALL
  SELECT id, 2, binned_at FROM company WHERE linkedin_url IS NOT NULL AND lower(rtrim(linkedin_url, '/')) = lower(rtrim(sqlc.narg(linkedin)::text, '/'))
  UNION ALL
  SELECT id, 3, binned_at FROM company WHERE name_key = app_normalize_text(@name::text)
)
SELECT id, (ARRAY['website', 'linkedin', 'name'])[strength]::text AS matched_by, (binned_at IS NOT NULL)::boolean AS binned
FROM found ORDER BY strength > 1, strength > 1 AND binned_at IS NOT NULL, strength, binned_at IS NOT NULL, id LIMIT 1;

-- The same for a page of them at once (the Waiting list, 1.254.0): what
-- MatchImportedCompany would find for each (their n from 1; none: no row; '':
-- they have no website). One pass over the companies, the keys of those
-- looked for worked out once; an import looks for one at a time, which the
-- query above does in less.
-- name: MatchImportedCompanies :many
WITH wanted AS MATERIALIZED (
  SELECT n, app_site_key(NULLIF((@websites::text[])[n], '')) AS site_key, app_normalize_text((@names::text[])[n]) AS name_key,
    lower(rtrim(NULLIF((@linkedins::text[])[n], ''), '/')) AS linkedin_key
  FROM generate_subscripts(@names::text[], 1) AS n
), found AS (
  SELECT w.n, c.id, 1 AS strength, c.binned_at IS NOT NULL AS binned FROM wanted w JOIN company c ON c.site_key = w.site_key
  UNION ALL
  SELECT w.n, c.id, 2, c.binned_at IS NOT NULL FROM wanted w JOIN company c ON c.linkedin_url IS NOT NULL AND lower(rtrim(c.linkedin_url, '/')) = w.linkedin_key
  UNION ALL
  SELECT w.n, c.id, 3, c.binned_at IS NOT NULL FROM wanted w JOIN company c ON c.name_key = w.name_key
)
SELECT DISTINCT ON (n) n::int AS n, id, (ARRAY['website', 'linkedin', 'name'])[strength]::text AS matched_by, binned::boolean AS binned
FROM found ORDER BY n, strength > 1, strength > 1 AND binned, strength, binned, id;

-- Which of these companies are in the Bin (with app.show_binned on): the
-- JobAdder import puts nothing on one.
-- name: CompaniesInBin :many
SELECT id FROM company WHERE id = ANY(@ids::text[]) AND binned_at IS NOT NULL;

-- Matching sees binned companies too, until hidden again.
-- name: ShowBinnedCompaniesForImport :exec
SELECT set_config('app.show_binned', 'on', true);

-- name: HideBinnedCompaniesAfterImport :exec
SELECT set_config('app.show_binned', '', true);

-- name: InsertImportedCompany :one
INSERT INTO company (tenant_id, name, type, website, phone, imported_from, created_by, created_at)
VALUES (app_current_tenant(), @name, 'client', sqlc.narg(website), sqlc.narg(phone), 'jobadder', app_current_user(),
  coalesce(sqlc.narg(created_at)::timestamptz, now()))
RETURNING id;

-- Bola learns (1.244.0): the companies the user may see whose name begins
-- with one of the words given (lowercase, unaccented, legal form left out),
-- to take their names and short forms out of a lesson.
-- name: CompanyNamesWithWords :many
SELECT name FROM company
WHERE binned_at IS NULL
  AND split_part(name_core, ' ', 1) = ANY (SELECT app_normalize_text(w) FROM unnest(@words::text[]) AS w)
ORDER BY updated_at DESC, id LIMIT @max_rows;

-- Bola answers a client's rate and benefits (1.299.0): the companies whose
-- name begins with a word of what was asked, those named in full first. core
-- is the name as compared: small letters, no accents, the legal form left out.
-- name: CompaniesBegunIn :many
SELECT c.id, c.name, c.name_core::text AS core
FROM company c
JOIN (SELECT app_company_name_core(@said::text) AS core) me ON split_part(c.name_core, ' ', 1) = ANY (string_to_array(me.core, ' '))
WHERE c.binned_at IS NULL AND c.name_core <> ''
ORDER BY strpos(' ' || me.core || ' ', ' ' || c.name_core || ' ') > 0 DESC, c.updated_at DESC, c.id
LIMIT @max_rows;

-- name: CompanyAsked :one
SELECT id, name, name_core::text AS core FROM company WHERE id = @id AND binned_at IS NULL;

-- How alike a word must be for CompaniesSpeltLike ("Nothwind" is 0.58 like
-- "Northwind Trading"), for the rest of the transaction only.
-- name: SetSpeltLikeThreshold :exec
SELECT set_config('pg_trgm.word_similarity_threshold', '0.4', true);

-- The companies spelt much like a name none is called: like the whole of
-- theirs or some words of it, the closest first.
-- name: CompaniesSpeltLike :many
SELECT c.id, c.name, c.name_core::text AS core
FROM company c
JOIN (SELECT app_company_name_core(@name::text) AS core) me ON me.core <% c.name_core
WHERE c.binned_at IS NULL
ORDER BY word_similarity(me.core, c.name_core) DESC, similarity(me.core, c.name_core) DESC, c.id
LIMIT @max_rows;

-- What is saved of these companies: terms of business, and any benefit or
-- step before an offer (a list saved with every row blank is nothing).
-- name: CompaniesSaved :many
SELECT c.id,
       EXISTS (SELECT 1 FROM company_terms t WHERE t.company_id = c.id
               AND (jsonb_array_length(t.tiers) > 0 OR t.notes IS NOT NULL OR t.signed_on IS NOT NULL)) AS has_terms,
       EXISTS (SELECT 1 FROM company_benefits b, jsonb_array_elements(b.benefits || b.pre_offer) x WHERE b.company_id = c.id
               AND (x ->> 'value' IS NOT NULL OR x ->> 'remarks' IS NOT NULL OR x ->> 'applies' IS NOT NULL OR x ->> 'byGrade' IS NOT NULL)) AS has_benefits
FROM company c
WHERE c.id = ANY (@ids::text[]);

-- Bola reads a client's benefits (1.249.0): each reading is its asker's own
-- (the database shows it to no one else).
-- name: InsertBenefitReading :one
INSERT INTO company_benefit_reading (tenant_id, company_id, source, file_name, storage_key, items)
VALUES (app_current_tenant(), @company_id, @source, sqlc.narg(file_name), sqlc.narg(storage_key), @items)
RETURNING *;

-- name: GetBenefitReading :one
SELECT * FROM company_benefit_reading WHERE id = @id AND company_id = @company_id;

-- The AI's reading, once (a repeated delivery changes nothing); the file it read goes.
-- name: SaveBenefitReading :one
WITH old AS (SELECT r.id, coalesce(r.storage_key, '') AS read_key FROM company_benefit_reading r
             WHERE r.id = @id AND r.status = 'reading' FOR UPDATE)
UPDATE company_benefit_reading b
SET status = @status, result = sqlc.narg(result), error = sqlc.narg(error), model = sqlc.narg(model),
    input_tokens = @input_tokens, output_tokens = @output_tokens, read_at = now(), storage_key = NULL
FROM old WHERE b.id = old.id
RETURNING b.asked_by, old.read_key::text AS read_key;

-- The asker's readings older than a week go (with their files, if never read).
-- name: ForgetOldBenefitReadings :many
DELETE FROM company_benefit_reading WHERE asked_by = app_current_user() AND created_at < now() - interval '7 days'
RETURNING coalesce(storage_key, '')::text AS storage_key;

-- Bola reads a client's terms of business (1.270.0): each reading is its
-- asker's own, as a benefits reading is.
-- name: InsertTermsReading :one
INSERT INTO company_terms_reading (tenant_id, company_id, source, file_name, storage_key)
VALUES (app_current_tenant(), @company_id, @source, sqlc.narg(file_name), sqlc.narg(storage_key))
RETURNING *;

-- name: GetTermsReading :one
SELECT * FROM company_terms_reading WHERE id = @id AND company_id = @company_id;

-- The AI's reading, once (a repeated delivery changes nothing); the file it read goes.
-- name: SaveTermsReading :one
WITH old AS (SELECT r.id, coalesce(r.storage_key, '') AS read_key FROM company_terms_reading r
             WHERE r.id = @id AND r.status = 'reading' FOR UPDATE)
UPDATE company_terms_reading t
SET status = @status, result = sqlc.narg(result), error = sqlc.narg(error), model = sqlc.narg(model),
    input_tokens = @input_tokens, output_tokens = @output_tokens, read_at = now(), storage_key = NULL
FROM old WHERE t.id = old.id
RETURNING t.asked_by, old.read_key::text AS read_key;

-- The asker's readings older than a week go (with their files, if never read).
-- name: ForgetOldTermsReadings :many
DELETE FROM company_terms_reading WHERE asked_by = app_current_user() AND created_at < now() - interval '7 days'
RETURNING coalesce(storage_key, '')::text AS storage_key;

-- The companies a record waiting in the JobAdder archive can be put on
-- (1.254.0's Waiting list, edited): these ids, or by every word of a search
-- in the name. Never one in the Bin.
-- name: CompaniesToPutOn :many
SELECT id, name, website FROM company
WHERE binned_at IS NULL AND CASE WHEN @by_id::boolean THEN id = ANY(@ids::text[])
  ELSE name_key LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w)) END
ORDER BY name_key, id LIMIT @max_rows;

-- LinkedIn's number for a company, kept by the LinkedIn page it was read from (00343, 1.254.9).
-- name: GetLinkedinNumber :one
SELECT * FROM company_linkedin_number WHERE page = @page;

-- name: LockLinkedinNumber :one
SELECT * FROM company_linkedin_number WHERE page = @page FOR UPDATE;

-- The first number read from a page (no row: someone kept one already).
-- name: InsertLinkedinNumber :one
INSERT INTO company_linkedin_number (tenant_id, page, linkedin_company_id, linkedin_name)
VALUES (app_current_tenant(), @page, @linkedin_company_id, sqlc.narg(linkedin_name))
ON CONFLICT (tenant_id, page) DO NOTHING
RETURNING *;

-- Read again: the newest read of the page is right. The same number read without a name keeps the name noted before.
-- name: UpdateLinkedinNumber :one
UPDATE company_linkedin_number SET linkedin_company_id = @linkedin_company_id, read_at = now(),
  linkedin_name = coalesce(sqlc.narg(linkedin_name), CASE WHEN linkedin_company_id = @linkedin_company_id THEN linkedin_name END)
WHERE page = @page
RETURNING *;

-- The lists' few facts of each company (1.287.0): its name, and the rates of its terms.
-- name: CompanyFactsRows :many
SELECT c.id, c.name, t.tiers FROM company c
LEFT JOIN company_terms t ON t.tenant_id = c.tenant_id AND t.company_id = c.id
WHERE c.id = ANY(@ids::text[]) AND c.binned_at IS NULL;

-- How many companies a view of the list finds (1.288.0): ListCompanies' own filters, without the words. A filter
-- added there is added here.
-- name: CountCompanies :one
SELECT count(*)::int FROM company
WHERE (sqlc.narg(type)::text IS NULL OR type = sqlc.narg(type)::text)
  AND (sqlc.narg(category)::text IS NULL OR category = sqlc.narg(category)::text)
  AND (sqlc.narg(owners)::text[] IS NULL OR owner_id = ANY (sqlc.narg(owners)::text[])
       OR (sqlc.arg(no_owner)::boolean AND owner_id IS NULL))
  AND (sqlc.narg(untouched_since)::timestamptz IS NULL OR touched_at < sqlc.narg(untouched_since)::timestamptz)
  AND (sqlc.narg(in_ids)::text[] IS NULL OR id = ANY (sqlc.narg(in_ids)::text[]))
  AND NOT EXISTS (SELECT 1 FROM unnest(sqlc.narg(not_ids)::text[]) AS x WHERE x = company.id);

-- Every company the user may see, by name (which of them hire elsewhere, 1.288.0).
-- name: EveryCompanyName :many
SELECT id, name FROM company;
