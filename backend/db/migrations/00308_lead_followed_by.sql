-- leads module (1.196.4): who follows a lead up, so the dashboard's Today
-- list puts its follow-ups on that person's list only (Leads › Today's still
-- lists everyone's). It is whoever marked the lead contacted or following
-- up, or sent its last follow-up. Leads being followed up get whoever last
-- did one of these (the audit log), else whoever saved the lead, while they
-- are a user of the company; otherwise nobody (the next to send a follow-up
-- or edit the lead takes it on).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE job_lead ADD COLUMN followed_by text CHECK (length(followed_by) <= 40);
UPDATE job_lead l SET followed_by = coalesce(
  (SELECT a.actor_id FROM audit_log a
   WHERE a.tenant_id = l.tenant_id AND a.entity_type = 'job_lead' AND a.entity_id = l.id
     AND (a.action = 'job_lead.followed_up' OR (a.action = 'job_lead.updated' AND a.changes -> 'status' ->> 'to' IN ('contacted', 'follow_up')))
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.tenant_id = l.tenant_id AND u.id = a.actor_id)
   ORDER BY a.created_at DESC, a.id DESC LIMIT 1),
  CASE WHEN EXISTS (SELECT 1 FROM app_user u WHERE u.tenant_id = l.tenant_id AND u.id = l.created_by) THEN l.created_by END)
WHERE l.status IN ('contacted', 'follow_up');

-- +goose Down
ALTER TABLE job_lead DROP COLUMN IF EXISTS followed_by;
