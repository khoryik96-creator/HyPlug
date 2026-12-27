-- leads module: queries over its own tables only (rule 3).

-- The candidates who fit each lead's ad (1.171.0). For these leads: when
-- they were last found, and whether finding them is due (never found, found
-- over a week ago, or the ad's text changed since) and not queued in the last
-- ten minutes. Leads that do not exist are left out.
-- name: LeadsPeopleState :many
SELECT l.id, l.people_at,
  (l.people_at IS NULL OR l.people_at < now() - interval '7 days'
    OR EXISTS (SELECT 1 FROM job_lead_evidence e WHERE e.lead_id = l.id AND e.observed_at > l.people_at))::boolean AS due,
  (l.people_asked_at IS NOT NULL AND l.people_asked_at > now() - interval '10 minutes'
    AND (l.people_at IS NULL OR l.people_asked_at > l.people_at))::boolean AS asked
FROM job_lead l
WHERE l.id = ANY (@ids::text[]);

-- name: MarkLeadPeopleAsked :exec
UPDATE job_lead SET people_asked_at = now() WHERE id = ANY (@ids::text[]);

-- name: LeadPeople :many
SELECT lead_id, candidate_id, why, snippet FROM lead_person WHERE lead_id = ANY (@ids::text[]) ORDER BY lead_id, position;

-- What a lead's candidates are found from: its title, company, place and ad text.
-- name: LeadForPeople :one
SELECT l.title, l.company_name, l.location, coalesce(e.description, '')::text AS ad
FROM job_lead l LEFT JOIN job_lead_evidence e ON e.lead_id = l.id
WHERE l.id = @id;

-- name: ClearLeadPeople :exec
DELETE FROM lead_person WHERE lead_id = @lead_id;

-- name: InsertLeadPerson :exec
INSERT INTO lead_person (tenant_id, lead_id, candidate_id, position, why, snippet, fits)
VALUES (app_current_tenant(), @lead_id, @candidate_id, @position, sqlc.narg(why), sqlc.narg(snippet), @fits);

-- name: LeadPeopleFound :exec
UPDATE job_lead SET people_at = now() WHERE id = @id;
