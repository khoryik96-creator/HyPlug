-- The job queue (1.261.2): what it costs no longer depends on what waits.
-- With an import's 100,000 jobs waiting, each function below read the whole
-- line (25 ms to 3 s), so a recorded call's words, a CV dropped in and a
-- question to Bola came that much later. Now each reads only what it is
-- about, through an index of just that:
--
--  * job_running_idx: the few jobs under way. For job_end_expired (as 00202
--    left it), a claim's look for workers that died, and the link check.
--  * job_pending_idx and job_kind_pending_idx: what waits, in the order it is
--    taken. For job_ready_idx and job_kind_ready_idx, which held the running
--    jobs as well.
--  * job_paid_ai_idx: the jobs job_ai_inflight counts, its own condition (of
--    00329) word for word: none of 100,000 CVs read without the AI. A new
--    paid kind changes both: the function changed alone counts right but
--    reads every waiting job again.
--  * job_tenant_status_idx: a company's jobs of some kinds and states (for
--    jobqueue.Active and Settings > System). For job_ai_allowance_active_idx.
--  * job_document_waiting_idx and job_person_waiting_idx (00346) hold only
--    jobs that name a document or a person; job_document_active_idx, the
--    same for fewer kinds, goes.
--
-- PostgreSQL chooses by figures it took earlier, perhaps with nothing
-- waiting. An index of waiting jobs then looks empty, so any that could
-- answer was walked from end to end. So each says in its condition what it
-- is for, and nothing else can use it: "attempts >= 0" (always so) is only
-- in the claims by rank, "max_attempts >= 1" (always so) in those by kind.
--
-- The claims take what they took, in the same order (priority, run_after,
-- id): the first job waiting, or whose worker died with tries left. Those two
-- are looked for apart, each through its index, and only the one taken is
-- locked, so another slot looking at that moment gets the next (the first 50
-- are looked at: more than there are slots). job_claim, and
-- job_claim_except_kinds without a lowest priority, are now the one with it.
-- Every signature stays: a worker of the version before calls them during an
-- update. job_claim_for_tenant (tests only) is as it was.
--
-- job_file_link_live asks the running jobs alone, no longer those waiting: a
-- worker opens a link only inside a job it claimed, the claim is committed
-- before its work starts, and the job stays running until it is done, failed
-- or given back. The whole payload is still searched, so a link counts under
-- any name in it.
--
-- A job queued writes one or two index entries fewer than before (never
-- more: five, and one each when it names a document, names a person or uses
-- the paid AI), and so does a claim.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- The queue stands still for the seconds the indexes take. Its strongest lock
-- comes first: taken last, for the DROPs, it could deadlock with a request
-- that had read the queue and waits to write to it.
LOCK TABLE job IN ACCESS EXCLUSIVE MODE;
DROP INDEX job_ready_idx;
DROP INDEX job_kind_ready_idx;
DROP INDEX job_ai_allowance_active_idx;
DROP INDEX job_document_active_idx;
DROP INDEX job_document_waiting_idx;
DROP INDEX job_person_waiting_idx;
CREATE INDEX job_running_idx ON job (queue, locked_until) WHERE status = 'running';
CREATE INDEX job_pending_idx ON job (queue, priority, run_after, id) WHERE status = 'pending' AND attempts >= 0;
CREATE INDEX job_kind_pending_idx ON job (queue, kind, priority, run_after, id) WHERE status = 'pending' AND max_attempts >= 1;
CREATE INDEX job_tenant_status_idx ON job (tenant_id, status, kind);
CREATE INDEX job_document_waiting_idx ON job ((payload->>'documentId'))
  WHERE status IN ('pending', 'running', 'held') AND payload->>'documentId' IS NOT NULL;
CREATE INDEX job_person_waiting_idx ON job ((payload->>'personId'))
  WHERE status IN ('pending', 'running', 'held') AND payload->>'personId' IS NOT NULL;
CREATE INDEX job_paid_ai_idx ON job (tenant_id, kind) WHERE status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix', 'company.read_benefits'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested', 'company.benefits_read'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'));

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_claim_except_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_lowest smallint)
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT j.id
             FROM (SELECT c.id, c.priority, c.run_after
                     FROM ((SELECT p.id, p.priority, p.run_after
                              FROM generate_series(1, 9) r CROSS JOIN LATERAL (
                                   SELECT id, priority, run_after FROM job
                                    WHERE queue = p_queue AND priority = r AND kind <> ALL (p_kinds)
                                      AND status = 'pending' AND attempts >= 0 AND run_after <= now()
                                    ORDER BY run_after, id LIMIT 50) p
                             WHERE r <= p_lowest)
                           UNION ALL
                           SELECT id, priority, run_after FROM job  -- a worker died mid-job
                            WHERE queue = p_queue AND priority <= p_lowest AND kind <> ALL (p_kinds)
                              AND status = 'running' AND locked_until < now() AND attempts < max_attempts) c
                    ORDER BY c.priority, c.run_after, c.id LIMIT 50) w
             JOIN job j ON j.id = w.id
              AND ((j.status = 'pending' AND j.run_after <= now())
                OR (j.status = 'running' AND j.locked_until < now() AND j.attempts < j.max_attempts))
            ORDER BY w.priority, w.run_after, w.id
            LIMIT 1
              FOR UPDATE OF j SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_claim_except_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[])
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT * FROM job_claim_except_kinds(p_queue, p_worker, p_lease_seconds, p_kinds, 9::smallint)
$$;

CREATE OR REPLACE FUNCTION job_claim(p_queue text, p_worker text, p_lease_seconds integer)
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT * FROM job_claim_except_kinds(p_queue, p_worker, p_lease_seconds, '{}', 9::smallint)
$$;

-- Each kind's own line, never the line of the others.
CREATE OR REPLACE FUNCTION job_claim_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[])
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT j.id
             FROM (SELECT c.id, c.priority, c.run_after
                     FROM ((SELECT p.id, p.priority, p.run_after
                              FROM unnest(p_kinds) k CROSS JOIN LATERAL (
                                   SELECT id, priority, run_after FROM job
                                    WHERE queue = p_queue AND kind = k
                                      AND status = 'pending' AND max_attempts >= 1 AND run_after <= now()
                                    ORDER BY priority, run_after, id LIMIT 50) p)
                           UNION ALL
                           SELECT id, priority, run_after FROM job  -- a worker died mid-job
                            WHERE queue = p_queue AND kind = ANY (p_kinds)
                              AND status = 'running' AND locked_until < now() AND attempts < max_attempts) c
                    ORDER BY c.priority, c.run_after, c.id LIMIT 50) w
             JOIN job j ON j.id = w.id
              AND ((j.status = 'pending' AND j.run_after <= now())
                OR (j.status = 'running' AND j.locked_until < now() AND j.attempts < j.max_attempts))
            ORDER BY w.priority, w.run_after, w.id
            LIMIT 1
              FOR UPDATE OF j SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_file_link_live(p_key text, p_sig text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT length(p_sig) >= 32 AND EXISTS (
    SELECT 1 FROM job WHERE queue = 'ai' AND status = 'running'
      AND (position('/' IN p_key) = 0 OR tenant_id = split_part(p_key, '/', 1))
      AND strpos(payload::text, '/' || p_key || '?') > 0
      AND strpos(payload::text, 'sig=' || p_sig) > 0)
$$;
-- +goose StatementEnd

-- +goose Down
LOCK TABLE job IN ACCESS EXCLUSIVE MODE;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_claim(p_queue text, p_worker text, p_lease_seconds integer)
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT id FROM job
            WHERE queue = p_queue
              AND ((status = 'pending' AND run_after <= now())
                OR (status = 'running' AND locked_until < now() AND attempts < max_attempts))  -- a worker died mid-job
            ORDER BY priority, run_after, id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_claim_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[])
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT id FROM job
            WHERE queue = p_queue AND kind = ANY (p_kinds)
              AND ((status = 'pending' AND run_after <= now())
                OR (status = 'running' AND locked_until < now() AND attempts < max_attempts))  -- a worker died mid-job
            ORDER BY priority, run_after, id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_claim_except_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[])
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT id FROM job
            WHERE queue = p_queue AND kind <> ALL (p_kinds)
              AND ((status = 'pending' AND run_after <= now())
                OR (status = 'running' AND locked_until < now() AND attempts < max_attempts))  -- a worker died mid-job
            ORDER BY priority, run_after, id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_claim_except_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_lowest smallint)
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT id FROM job
            WHERE queue = p_queue AND priority <= p_lowest AND kind <> ALL (p_kinds)
              AND ((status = 'pending' AND run_after <= now())
                OR (status = 'running' AND locked_until < now() AND attempts < max_attempts))  -- a worker died mid-job
            ORDER BY priority, run_after, id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
  RETURNING *
$$;

CREATE OR REPLACE FUNCTION job_file_link_live(p_key text, p_sig text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT length(p_sig) >= 32 AND EXISTS (
    SELECT 1 FROM job WHERE queue = 'ai' AND status IN ('pending', 'running')
      AND (position('/' IN p_key) = 0 OR tenant_id = split_part(p_key, '/', 1))
      AND strpos(payload::text, '/' || p_key || '?') > 0
      AND strpos(payload::text, 'sig=' || p_sig) > 0)
$$;
-- +goose StatementEnd
DROP INDEX job_running_idx;
DROP INDEX job_pending_idx;
DROP INDEX job_kind_pending_idx;
DROP INDEX job_paid_ai_idx;
DROP INDEX job_tenant_status_idx;
DROP INDEX job_document_waiting_idx;
DROP INDEX job_person_waiting_idx;
CREATE INDEX job_ready_idx ON job (queue, priority, run_after) WHERE status IN ('pending', 'running');
CREATE INDEX job_kind_ready_idx ON job (queue, kind, priority, run_after) WHERE status IN ('pending', 'running');
CREATE INDEX job_ai_allowance_active_idx ON job (tenant_id, kind) WHERE status IN ('pending', 'running');
CREATE INDEX job_document_active_idx ON job ((payload->>'documentId'))
  WHERE status IN ('pending', 'running', 'held') AND kind LIKE 'document.%';
CREATE INDEX job_document_waiting_idx ON job ((payload->>'documentId')) WHERE status IN ('pending', 'running', 'held');
CREATE INDEX job_person_waiting_idx ON job ((payload->>'personId')) WHERE status IN ('pending', 'running', 'held');
