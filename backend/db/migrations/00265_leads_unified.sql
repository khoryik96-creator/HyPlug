-- Leads as one list (Job leads), whatever brought each lead in.
--
-- * origin: how a lead came in (a source's feed or careers page, saved by
--   hand, read from LinkedIn by the companion, picked from a Lead finder run).
-- * url_key: the ad's address reduced to what names the ad (LinkedIn ads as
--   linkedin.com/jobs/view/<id>, whatever the country host, slug or search
--   page; other sites without tracking parameters), so one ad is one lead.
--   Existing leads: only the earliest of each ad gets it; the copies saved
--   before keep none, so nothing is lost and the index holds.
-- * statuses: CV Studio's "to contact" and "following up" are added, with a
--   follow-up date; its "won" is "client" here and its "closed" is "ignored".
-- * the saved ad text says whether it was cut to fit.

-- +goose Up
-- The same rule as leads.URLKey in Go (a test checks they agree). Kept for
-- that test and for any later backfill.
-- +goose StatementBegin
CREATE FUNCTION job_lead_url_key(address text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  m text[];
  host text;
  path text;
  query text;
  job text;
  kept text;
BEGIN
  m := regexp_match(btrim(address), '^[Hh][Tt][Tt][Pp][Ss]?://([^/?#@\s]+)(/[^?#\s]*)?(\?[^#\s]*)?(#.*)?$');
  IF m IS NULL THEN
    RETURN NULL;
  END IF;
  host := lower(m[1]);
  IF left(host, 4) = 'www.' THEN
    host := substr(host, 5);
  END IF;
  path := coalesce(m[2], '');
  query := coalesce(substr(m[3], 2), '');
  IF host = 'linkedin.com' OR host LIKE '%.linkedin.com' THEN
    job := (regexp_match(path, '^/jobs/view/(?:[^/]*-)?([0-9]{1,24})/?$'))[1];
    IF job IS NULL AND path ~ '^/jobs(/search(-results)?|/collections/[^/]+)?/?$' THEN
      job := (regexp_match('&' || query || '&', '&currentJobId=([0-9]{1,24})&'))[1];
    END IF;
    IF job IS NOT NULL THEN
      RETURN 'linkedin.com/jobs/view/' || job;
    END IF;
  END IF;
  path := regexp_replace(path, '/+$', '');
  SELECT string_agg(p, '&' ORDER BY p COLLATE "C") INTO kept
  FROM regexp_split_to_table(query, '&') AS p
  WHERE p <> '' AND lower(split_part(p, '=', 1)) !~
    '^(utm_.*|gclid|dclid|fbclid|msclkid|gh_src|trk|trkinfo|trackingid|refid|ref|referrer|src|source|lever-source|lever-origin|mc_cid|mc_eid|_hsenc|_hsmi|li_fat_id|igshid)$';
  RETURN host || path || CASE WHEN kept IS NULL THEN '' ELSE '?' || kept END;
END;
$$;
-- +goose StatementEnd

ALTER TABLE job_lead
  ADD COLUMN origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('feed', 'manual', 'linkedin', 'finder')),
  ADD COLUMN url_key text CHECK (length(url_key) BETWEEN 1 AND 1000),
  ADD COLUMN follow_up_on date;
UPDATE job_lead SET origin = 'feed' WHERE source_kind IS NOT NULL;

UPDATE job_lead l SET url_key = first.key
FROM (
  SELECT DISTINCT ON (tenant_id, job_lead_url_key(url)) id, job_lead_url_key(url) AS key
  FROM job_lead
  WHERE job_lead_url_key(url) IS NOT NULL
  ORDER BY tenant_id, job_lead_url_key(url), first_seen_at, id
) first
WHERE l.id = first.id;
CREATE UNIQUE INDEX job_lead_url_key_idx ON job_lead (tenant_id, url_key) WHERE url_key IS NOT NULL;

ALTER TABLE job_lead DROP CONSTRAINT job_lead_status_check;
ALTER TABLE job_lead ADD CONSTRAINT job_lead_status_check
  CHECK (status IN ('new', 'to_contact', 'contacted', 'follow_up', 'client', 'ignored'));

ALTER TABLE job_lead_evidence ADD COLUMN truncated boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE job_lead_evidence DROP COLUMN truncated;
UPDATE job_lead SET status = 'new' WHERE status = 'to_contact';
UPDATE job_lead SET status = 'contacted' WHERE status = 'follow_up';
ALTER TABLE job_lead DROP CONSTRAINT job_lead_status_check;
ALTER TABLE job_lead ADD CONSTRAINT job_lead_status_check CHECK (status IN ('new', 'contacted', 'client', 'ignored'));
DROP INDEX job_lead_url_key_idx;
ALTER TABLE job_lead DROP COLUMN follow_up_on, DROP COLUMN url_key, DROP COLUMN origin;
DROP FUNCTION job_lead_url_key(text);
