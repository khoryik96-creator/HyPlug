-- leads module: queries over its own tables only (rule 3). Pitching a
-- candidate to a company that is hiring (1.281.0, 00373).

-- The agencies with a fresh open lead nobody contacted yet (ids only).
-- name: FreshLeadTenants :many
SELECT job_lead_fresh_tenants(@since::timestamptz)::text;

-- The fresh open leads nobody contacted yet (one per job, as the inbox lists
-- them) whose candidates were never found, or not since found_before, and
-- are not being found now: the newest first.
-- name: LeadsToFindPeopleFor :many
SELECT l.id FROM job_lead l
WHERE l.status IN ('new', 'to_contact') AND l.closed_at IS NULL AND l.first_seen_at >= @since
  AND (l.people_at IS NULL OR l.people_at < @found_before)
  AND (l.people_asked_at IS NULL OR l.people_asked_at < now() - interval '30 minutes')
  AND (l.job_key IS NULL OR NOT EXISTS (SELECT 1 FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key AND o.closed_at IS NULL AND o.id < l.id))
ORDER BY l.first_seen_at DESC, l.id DESC
LIMIT @row_limit;

-- A lead as whom to tell is decided: locked until the transaction ends, so
-- that two finds at once tell one person. told: someone was already told of
-- it, or pitched to it, on this lead or on another ad for the same job.
-- name: LeadToPitch :one
SELECT sqlc.embed(l),
  EXISTS (SELECT 1 FROM lead_pitch p JOIN job_lead o ON o.id = p.lead_id
    WHERE o.id = l.id OR (o.tenant_id = l.tenant_id AND o.job_key = l.job_key))::boolean AS told
FROM job_lead l WHERE l.id = @id FOR UPDATE OF l;

-- name: TellOfPitch :exec
INSERT INTO lead_pitch (tenant_id, lead_id, candidate_id, position, told_to, told_at)
VALUES (app_current_tenant(), @lead_id, @candidate_id, @position, @told_to::text, now())
ON CONFLICT (lead_id, candidate_id) DO NOTHING;

-- Who was pitched to these leads' companies, the first first (those the
-- caller may not see are hidden): for the lead itself, or since then for
-- another ad of the same company (other_title: that one's, else '').
-- name: PitchedOnLeads :many
SELECT l.id AS lead_id, p.candidate_id, p.pitched_at, p.pitched_by, ''::text AS other_title, false AS other
FROM job_lead l JOIN lead_pitch p ON p.lead_id = l.id AND p.pitched_at IS NOT NULL
WHERE l.id = ANY (@ids::text[])
UNION ALL
SELECT l.id, p.candidate_id, p.pitched_at, p.pitched_by, o.title, true
FROM job_lead l
JOIN job_lead o ON o.tenant_id = l.tenant_id AND o.company_key = l.company_key AND o.id <> l.id
JOIN lead_pitch p ON p.lead_id = o.id AND p.pitched_at >= @since::timestamptz
WHERE l.id = ANY (@ids::text[])
ORDER BY lead_id, other, pitched_at, candidate_id;

-- The leads themselves.
-- name: LeadsByID :many
SELECT * FROM job_lead WHERE id = ANY (@ids::text[]);

-- name: NotePitched :exec
INSERT INTO lead_pitch (tenant_id, lead_id, candidate_id, pitched_at, pitched_by)
VALUES (app_current_tenant(), @lead_id, @candidate_id, now(), app_current_user())
ON CONFLICT (lead_id, candidate_id) DO UPDATE SET pitched_at = excluded.pitched_at, pitched_by = excluded.pitched_by;

-- What the caller was told of since then and is still to do: the lead is
-- open, nobody contacted its company (for this ad, or since contacted_since
-- for another) or pitched anyone for it, and no job was made from it. The
-- newest first, each lead's candidates best first.
-- name: PitchesToldOf :many
SELECT sqlc.embed(l), p.candidate_id, p.told_at
FROM lead_pitch p JOIN job_lead l ON l.id = p.lead_id
WHERE p.told_to = app_current_user() AND p.told_at >= @since::timestamptz
  AND l.status IN ('new', 'to_contact') AND l.closed_at IS NULL AND l.job_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM job_lead c
    WHERE c.tenant_id = l.tenant_id AND c.company_key = l.company_key AND c.contacted_at >= @contacted_since::timestamptz)
ORDER BY p.told_at DESC, p.lead_id DESC, p.position
LIMIT @row_limit;

-- The open leads first seen since then (one per job), with their ads'
-- words, to tell which of them a candidate fits: those with a title like
-- theirs first, then the others, the newest first.
-- name: OpenLeadsLike :many
SELECT sqlc.embed(l), coalesce(e.description, '')::text AS ad
FROM job_lead l LEFT JOIN job_lead_evidence e ON e.lead_id = l.id
WHERE l.closed_at IS NULL AND l.status <> 'ignored' AND l.job_id IS NULL AND l.first_seen_at >= @since
  AND (l.job_key IS NULL OR NOT EXISTS (SELECT 1 FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key AND o.closed_at IS NULL AND o.id < l.id))
ORDER BY (similarity(l.title, @title::text) >= 0.2) DESC, l.first_seen_at DESC, l.id DESC
LIMIT @row_limit;

-- Whom a candidate was pitched to since then, the newest first.
-- name: PitchesOfCandidate :many
SELECT l.title, l.company_name, p.pitched_at::timestamptz AS pitched_at
FROM lead_pitch p JOIN job_lead l ON l.id = p.lead_id
WHERE p.candidate_id = @candidate_id AND p.pitched_at >= @since::timestamptz
ORDER BY p.pitched_at DESC, l.id DESC
LIMIT @row_limit;

-- Merging duplicate candidates: what the one kept has stands. What a merge
-- moves is what the person merging sees (both candidates).
-- name: MoveCandidatePitches :exec
UPDATE lead_pitch AS p SET candidate_id = @to_id
WHERE p.candidate_id = @from_id
  AND NOT EXISTS (SELECT 1 FROM lead_pitch k WHERE k.lead_id = p.lead_id AND k.candidate_id = @to_id);
