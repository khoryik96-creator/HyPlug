-- today module: the Today list's Archive (1.259.0). Done is on every row and
-- goes to the person's own archive, kept for 30 days.
--
-- today_done is what a person finished: the row's key (its kind and the ids
-- it is about), how (done, a lead's follow-up sent, an applicant not a fit),
-- the ids and the number its line needs, and when. Never a name, a note's
-- words, a salary or a fee: the line is made from the records when shown.
-- fact_at is what the row was about, as a time (an interview's start, when
-- the newest email came up for approval, ...): a row that comes back for
-- something new and is done again is a second thing done.
--
-- today_mark.fact_at is the same time, kept with the mark, so only something
-- newer brings a done row back. Marks outlive the archive's 30 days: a row
-- done stays off the list.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE today_mark ADD COLUMN fact_at timestamptz;

CREATE TABLE today_done (
  tenant_id      text NOT NULL REFERENCES tenant (id),
  user_id        text NOT NULL,
  item_key       text NOT NULL CHECK (item_key ~ '^[a-z_]{1,30}:[A-Za-z0-9_:.-]{1,200}$'),
  fact_at        timestamptz NOT NULL,
  how            text NOT NULL CHECK (how IN ('done', 'sent', 'not_a_fit')),
  done_at        timestamptz NOT NULL DEFAULT now(),
  candidate_id   text,
  application_id text,
  job_id         text,
  number         integer NOT NULL DEFAULT 0 CHECK (number >= 0),
  PRIMARY KEY (tenant_id, user_id, item_key, fact_at),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
-- A person's days, newest first; and what the upkeep deletes, in every company.
CREATE INDEX today_done_when_idx ON today_done (tenant_id, user_id, done_at DESC);
CREATE INDEX today_done_old_idx ON today_done (done_at);

-- Every table holding tenant data has row-level security (a test checks
-- this). Each person reads and changes only their own archive, whatever
-- their role.
ALTER TABLE today_done ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON today_done
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY own_row ON today_done AS RESTRICTIVE
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());

-- For the worker's upkeep: what was finished over 30 days ago leaves every
-- person's archive, in every company, also of someone who no longer opens
-- HyPlug. Only the archive's rows: the marks stay (a done row does not come
-- back), and so does a task's own record. Returns how many went.
-- +goose StatementBegin
CREATE FUNCTION today_forget_old_done()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM today_done WHERE done_at < now() - interval '30 days' RETURNING 1)
  SELECT count(*)::integer FROM gone
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION today_forget_old_done() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION today_forget_old_done() TO hiringplug_app;

-- When a run's emails came up for someone's OK: a run made days before, or
-- one that ran late, is new to who must approve it only from then.
ALTER TABLE automation_run ADD COLUMN waiting_since timestamptz;
UPDATE automation_run SET waiting_since = greatest(created_at, due_at) WHERE status = 'to_approve';

-- What was marked done in the 30 days before this update, as far as the
-- marks allow: the ids each row was about, found from its key. A record
-- deleted since shows a plain line; a kind no longer on the list (waiting,
-- gone in 1.254.1) is left out.
INSERT INTO today_done (tenant_id, user_id, item_key, fact_at, how, done_at, candidate_id, application_id, job_id)
SELECT m.tenant_id, m.user_id, m.item_key,
       coalesce(iv.starts_at, CASE WHEN m.kind = 'offer_ends' THEN o.expires_on::timestamp AT TIME ZONE 'UTC'
                                   WHEN m.kind = 'possible_match' AND m.third ~ '^[0-9]{9,11}$' THEN to_timestamp(m.third::bigint) END, m.marked_at),
       'done', m.marked_at, a.candidate_id, a.id,
       coalesce(a.job_order_id, l.job_id, CASE m.kind WHEN 'no_feedback' THEN m.id WHEN 'possible_match' THEN m.id WHEN 'automation_approval' THEN m.third END)
FROM (SELECT tenant_id, user_id, item_key, marked_at, split_part(item_key, ':', 1) AS kind, split_part(item_key, ':', 2) AS id, split_part(item_key, ':', 3) AS third
      FROM today_mark WHERE mark = 'done' AND marked_at > now() - interval '30 days') m
LEFT JOIN offer o ON m.kind IN ('offer_ends', 'offer_approval') AND o.tenant_id = m.tenant_id AND o.id = m.id
LEFT JOIN interview iv ON m.kind IN ('interview', 'interview_quiet', 'feedback_due') AND iv.tenant_id = m.tenant_id AND iv.id = m.id
LEFT JOIN client_shortlist_candidate c ON m.kind = 'client_answer' AND c.tenant_id = m.tenant_id AND c.id = m.id
LEFT JOIN client_shortlist l ON m.kind = 'client_quiet' AND l.tenant_id = m.tenant_id AND l.id = m.id
LEFT JOIN recruiter_task t ON m.kind = 'task' AND t.tenant_id = m.tenant_id AND t.id = m.id
LEFT JOIN application a ON a.tenant_id = m.tenant_id
  AND a.id = coalesce(o.application_id, iv.application_id, c.application_id, t.application_id, CASE WHEN m.kind = 'new_applicant' THEN m.id END)
WHERE m.kind IN ('offer_ends', 'client_answer', 'new_applicant', 'interview', 'offer_approval', 'client_quiet', 'no_feedback', 'interview_quiet',
  'mention', 'task', 'feedback_due', 'automation_approval', 'possible_match');

-- What an old mark was about, where that is a time still to come when the
-- row is done (so when it was marked says nothing of it): an interview's
-- start, back when it is moved from now on; the day an offer lapses, which
-- does not change, so never back.
UPDATE today_mark m SET fact_at = iv.starts_at FROM interview iv
WHERE m.mark = 'done' AND iv.tenant_id = m.tenant_id AND split_part(m.item_key, ':', 1) IN ('interview', 'interview_quiet', 'feedback_due')
  AND iv.id = split_part(m.item_key, ':', 2);
UPDATE today_mark m SET fact_at = o.expires_on::timestamp AT TIME ZONE 'UTC' FROM offer o
WHERE m.mark = 'done' AND o.tenant_id = m.tenant_id AND split_part(m.item_key, ':', 1) = 'offer_ends'
  AND o.id = split_part(m.item_key, ':', 2);

-- +goose Down
DROP FUNCTION IF EXISTS today_forget_old_done();
DROP TABLE IF EXISTS today_done;
ALTER TABLE today_mark DROP COLUMN IF EXISTS fact_at;
ALTER TABLE automation_run DROP COLUMN IF EXISTS waiting_since;
