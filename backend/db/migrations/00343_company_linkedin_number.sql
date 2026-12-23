-- companies module (1.254.9): LinkedIn's number for a company, kept once the
-- companion has read it from the company's LinkedIn page, for the whole
-- agency. Kept by the page it was read from, not by the company: a company
-- has the number of the page it has now, so one whose page is changed or
-- removed has none, one whose page is put back has its own again, and a
-- merge has nothing to move (the company kept has its own page's number, or
-- the duplicate's when it takes over the duplicate's page).
-- page: https://www.linkedin.com/company/<name>/ in lower case, however the
--   company's page was saved (as app and web read it: any linkedin.com host,
--   anything after the name aside).
-- linkedin_name: the name LinkedIn showed; null when it was not noted.
--
-- Filled from what was read before: Find HR's scans, its Apollo lookups and
-- the contacts' LinkedIn checks, which say which page the number was read
-- from; and a person's client follows (Leads > Clients), which do not, only
-- where the company was last edited over a day before it was followed: every
-- change of its page is an edit, so the number was read from the page it has
-- today. A page is filled only when it is a company's page today and every
-- number read from it is the same one (and is its address's own, when that
-- is a number). read_at is when it was read (for a follow at the earliest).
-- One pass over each table, run as their owner, whom row-level security does
-- not limit; every step stays inside one agency (tenant_id).
-- contacts module: a contact's check takes a company page with an encoded
-- letter in its address (%C3%A9, as LinkedIn writes an accent or a sign), as
-- the server and the companion do; the table alone refused it.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE contact_linkedin_check DROP CONSTRAINT contact_linkedin_check_company_url_check,
  ADD CONSTRAINT contact_linkedin_check_company_url_check CHECK (company_url ~ '^https://www\.linkedin\.com/company/([A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+/$');

CREATE TABLE company_linkedin_number (
  tenant_id           text NOT NULL REFERENCES tenant (id),
  page                text NOT NULL CHECK (page ~ '^https://www\.linkedin\.com/company/([a-z0-9_-]|%[0-9a-f]{2})+/$'),
  linkedin_company_id text NOT NULL CHECK (linkedin_company_id ~ '^[0-9]{1,24}$'),
  linkedin_name       text CHECK (length(linkedin_name) BETWEEN 1 AND 200),
  read_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, page)
);
ALTER TABLE company_linkedin_number ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON company_linkedin_number
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

WITH company_page AS MATERIALIZED (
  SELECT c.tenant_id, c.id, c.updated_at, lower((regexp_match(c.linkedin_url,
    '^\s*(?:https?://)?(?:[a-z0-9-]+\.)*linkedin\.com/company/((?:[a-z0-9_-]|%[0-9a-f]{2})+)(?:[/?#]|\s*$)', 'i'))[1]) AS slug
  FROM company c WHERE c.linkedin_url IS NOT NULL
), seen AS (
  SELECT tenant_id, linkedin_company_url AS url, linkedin_company_id AS number, linkedin_company_name AS name, started_at AS read_at
  FROM hr_scan WHERE linkedin_company_url IS NOT NULL
  UNION ALL
  SELECT tenant_id, linkedin_company_url, linkedin_company_id, linkedin_company_name, created_at FROM hr_apollo_lookup
  UNION ALL
  SELECT tenant_id, company_url, linkedin_company_id, NULL, coalesce(checked_at, created_at)
  FROM contact_linkedin_check WHERE status = 'observed' AND linkedin_company_id IS NOT NULL
), number_read AS (
  SELECT tenant_id, number, name, read_at, lower((regexp_match(url,
    '^\s*(?:https?://)?(?:[a-z0-9-]+\.)*linkedin\.com/company/((?:[a-z0-9_-]|%[0-9a-f]{2})+)(?:[/?#]|\s*$)', 'i'))[1]) AS slug
  FROM seen
  UNION ALL
  SELECT f.tenant_id, f.linkedin_company_id, NULL, f.created_at, p.slug
  FROM lead_follow f JOIN company_page p ON p.tenant_id = f.tenant_id AND p.id = f.company_id
  WHERE f.linkedin_company_id IS NOT NULL AND p.updated_at < f.created_at - interval '1 day'
)
INSERT INTO company_linkedin_number (tenant_id, page, linkedin_company_id, linkedin_name, read_at)
SELECT r.tenant_id, 'https://www.linkedin.com/company/' || r.slug || '/', min(r.number),
  left((array_agg(btrim(r.name) ORDER BY r.read_at DESC) FILTER (WHERE btrim(r.name) <> ''))[1], 200), max(r.read_at)
FROM number_read r
WHERE r.slug IS NOT NULL AND r.number ~ '^[0-9]{1,24}$'
  AND EXISTS (SELECT 1 FROM company_page p WHERE p.tenant_id = r.tenant_id AND p.slug = r.slug)
GROUP BY r.tenant_id, r.slug
HAVING count(DISTINCT r.number) = 1 AND (r.slug !~ '^[0-9]+$' OR r.slug = min(r.number));

-- +goose Down
DROP TABLE IF EXISTS company_linkedin_number;
-- Not checked against the rows there: one made since may have an encoded address.
ALTER TABLE contact_linkedin_check DROP CONSTRAINT contact_linkedin_check_company_url_check,
  ADD CONSTRAINT contact_linkedin_check_company_url_check CHECK (company_url ~ '^https://www\.linkedin\.com/company/[A-Za-z0-9_-]+/$') NOT VALID;
