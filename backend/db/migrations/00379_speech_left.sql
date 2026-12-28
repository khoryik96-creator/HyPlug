-- What the AI worker may read for the reader of recorded calls (1.290.1).
--
--  * job_claim_waiting() (00378) took any recording 45 seconds old, also one
--    that a reader had taken and that waits for its next try. Such a one may
--    be what ended its reader (the next one of its name gives it back:
--    job_release_worker), and the AI worker must not open it, with all that
--    it has in hand. Now only one nobody has taken yet, or whose reader is
--    gone with nobody of its name to give it back (its lease ran out).
--    Written as "attempts < 1", never "= 0": that is also "attempts >= 0",
--    the mark of job_pending_idx (00351), and PostgreSQL then read the whole
--    queue in its order, with an import's jobs in it, to find one kind.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_claim_waiting(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_seconds integer)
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
                                      AND attempts < 1  -- nobody has taken it
                                      AND created_at <= now() - make_interval(secs => p_seconds)
                                    ORDER BY priority, run_after, id LIMIT 50) p)
                           UNION ALL
                           SELECT id, priority, run_after FROM job  -- its reader is gone, and none of its name came back
                            WHERE queue = p_queue AND kind = ANY (p_kinds)
                              AND status = 'running' AND locked_until < now() AND attempts < max_attempts
                              AND created_at <= now() - make_interval(secs => p_seconds)) c
                    ORDER BY c.priority, c.run_after, c.id LIMIT 50) w
             JOIN job j ON j.id = w.id
              AND ((j.status = 'pending' AND j.run_after <= now() AND j.attempts < 1)
                OR (j.status = 'running' AND j.locked_until < now() AND j.attempts < j.max_attempts))
            ORDER BY w.priority, w.run_after, w.id
            LIMIT 1
              FOR UPDATE OF j SKIP LOCKED
         )
  RETURNING *
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_claim_waiting(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_seconds integer)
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
                                      AND created_at <= now() - make_interval(secs => p_seconds)
                                    ORDER BY priority, run_after, id LIMIT 50) p)
                           UNION ALL
                           SELECT id, priority, run_after FROM job  -- a worker died mid-job
                            WHERE queue = p_queue AND kind = ANY (p_kinds)
                              AND status = 'running' AND locked_until < now() AND attempts < max_attempts
                              AND created_at <= now() - make_interval(secs => p_seconds)) c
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
-- +goose StatementEnd
