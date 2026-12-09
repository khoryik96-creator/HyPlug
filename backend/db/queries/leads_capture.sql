-- The LinkedIn companion's job search (1.160.0): which of the jobs it read
-- are in Leads already, by the ad's address or by company and title.

-- The leads for these ads (their url_key).
-- name: LeadsByURLKeys :many
SELECT id, url_key::text AS url_key FROM job_lead WHERE url_key = ANY(@keys::text[]);

-- The leads with these companies and titles: each key is the company and
-- title in lower case, runs of spaces as one, joined by a unit separator
-- (leads.companyTitleKey).
-- name: LeadsByCompanyTitles :many
SELECT DISTINCT ON (key) id, key::text AS key
FROM (SELECT l.id, lower(regexp_replace(btrim(l.company_name), '\s+', ' ', 'g')) || chr(31) || lower(regexp_replace(btrim(l.title), '\s+', ' ', 'g')) AS key
      FROM job_lead l) k
WHERE key = ANY(@keys::text[])
ORDER BY key, id;
