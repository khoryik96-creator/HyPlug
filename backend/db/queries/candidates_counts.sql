-- How many candidates a view of the list finds (1.288.0): SearchCandidates' own filters, without those on words,
-- CVs or salaries (such a search is not counted). A filter added there is added here.
-- name: CountFound :one
SELECT count(*)::int FROM candidate c
WHERE (cardinality(@availability::text[]) = 0 OR c.availability = ANY (@availability::text[]))
  AND (cardinality(@wa_kinds::text[]) = 0 OR (CASE
         WHEN c.work_authorization = 'local' THEN 'local'
         WHEN c.work_authorization = 'requires_visa' THEN 'needs_pass'
         WHEN c.work_authorization = 'expat_eligible' AND c.work_authorization_basis = 'permanent_resident' THEN 'pr'
         WHEN c.work_authorization = 'expat_eligible' THEN 'expat'
         ELSE 'unknown' END) = ANY (@wa_kinds::text[]))
  AND (cardinality(@nationality::text[]) = 0 OR c.nationality = ANY (@nationality::text[]))
  AND (cardinality(@residence::text[]) = 0 OR c.residence_country = ANY (@residence::text[]))
  AND (cardinality(@sources::text[]) = 0 OR c.source = ANY (@sources::text[]))
  AND (cardinality(@industries::text[]) = 0 OR lower(c.industry) = ANY (app_lower_array(@industries::text[])) OR c.id = ANY(@industry_candidate_ids::text[]))
  AND (cardinality(@skills::text[]) = 0
       OR (@all_skills::boolean AND app_lower_array(c.skills) @> app_lower_array(@skills::text[]))
       OR (NOT @all_skills::boolean AND app_lower_array(c.skills) && app_lower_array(@skills::text[])))
  AND (cardinality(@tags::text[]) = 0 OR app_lower_array(c.tags) @> app_lower_array(@tags::text[]))
  AND (cardinality(@specializations::text[]) = 0 OR lower(c.specialization) = ANY (app_lower_array(@specializations::text[])))
  AND (cardinality(@certifications::text[]) = 0 OR app_lower_array(c.certifications) @> app_lower_array(@certifications::text[]))
  AND (sqlc.narg(location)::text IS NULL
       OR c.location ILIKE '%' || replace(replace(replace(sqlc.narg(location)::text, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  AND (sqlc.narg(notice_max_days)::int IS NULL OR (c.notice_period_value IS NOT NULL AND
       c.notice_period_value * CASE c.notice_period_unit WHEN 'day' THEN 1 WHEN 'week' THEN 7 ELSE 30 END <= sqlc.narg(notice_max_days)::int))
  AND (sqlc.narg(owners)::text[] IS NULL OR c.owner_id = ANY (sqlc.narg(owners)::text[])
       OR (sqlc.arg(no_owner)::boolean AND c.owner_id IS NULL))
  AND (sqlc.narg(in_ids)::text[] IS NULL OR c.id = ANY (sqlc.narg(in_ids)::text[])) -- a folder's
  AND NOT EXISTS (SELECT 1 FROM unnest(sqlc.narg(not_ids)::text[]) AS x WHERE x = c.id) -- those in touch lately (quiet for)
  AND (sqlc.narg(updated_within_days)::int IS NULL OR c.updated_at >= now() - make_interval(days => sqlc.narg(updated_within_days)::int));
