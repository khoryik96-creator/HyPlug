-- The LinkedIn companion's job search (1.160.0): which of the jobs it read
-- are in Leads already, by the ad's address or by company and title.

-- The leads for these ads (their url_key).
-- name: LeadsByURLKeys :many
SELECT id, url_key::text AS url_key FROM job_lead WHERE url_key = ANY(@keys::text[]);

-- The leads with these companies and titles: each key is the company and
-- title in lower case, runs of spaces as one, joined by a unit separator
-- (leads.companyTitleKey). A space is every kind Go's strings.Fields splits
-- on (tabs, line breaks, non-breaking and ideographic spaces too), so a
-- title saved with one still matches.
-- name: LeadsByCompanyTitles :many
SELECT DISTINCT ON (key) id, key::text AS key
FROM (SELECT l.id,
        lower(btrim(regexp_replace(l.company_name, '[[:space:]\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', ' ', 'g'))) || chr(31) ||
        lower(btrim(regexp_replace(l.title, '[[:space:]\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', ' ', 'g'))) AS key
      FROM job_lead l) k
WHERE key = ANY(@keys::text[])
ORDER BY key, id;
