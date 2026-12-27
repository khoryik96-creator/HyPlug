-- Recorded calls read by a program of their own, several pieces at a time
-- (1.290.0):
--
--  * job_release_worker(): what a worker's name still holds goes back to the
--    line at once. A worker that starts under a name that was in use (its
--    container started again, or the reader's next child) calls it once,
--    holding nothing, before its first claim: so a piece of a call whose
--    reader died is read again within a second, not when its lease has run
--    out. The try stays counted, as the piece may be what ended it. Its place
--    stays too: run_after is not touched, or it would go behind all that
--    waited meanwhile. On its last try it ends now, and the app is told
--    (job_end_expired).
--  * job_claim_waiting(): as job_claim_kinds (00351), only what was queued at
--    least p_seconds ago: the AI worker's way to read what no reader of
--    recorded calls has taken.
--  * server_process: the reader of recorded calls ('speech') says that it
--    runs, as the workers do.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION job_release_worker(p_queue text, p_worker text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
BEGIN
  UPDATE job SET status = 'pending', locked_by = NULL, locked_until = NULL, updated_at = now()
   WHERE queue = p_queue AND status = 'running' AND locked_by = p_worker AND attempts < max_attempts;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN
    PERFORM pg_notify('job_' || p_queue, 'released');
  END IF;
  UPDATE job SET locked_until = now() - interval '1 second', updated_at = now()
   WHERE queue = p_queue AND status = 'running' AND locked_by = p_worker;
  IF FOUND THEN
    PERFORM job_end_expired(p_queue, NULL);
  END IF;
  RETURN n;
END
$$;

CREATE FUNCTION job_claim_waiting(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_seconds integer)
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
REVOKE ALL ON FUNCTION job_release_worker(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION job_claim_waiting(text, text, integer, text[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_release_worker(text, text) TO hiringplug_app, hiringplug_ai;
GRANT EXECUTE ON FUNCTION job_claim_waiting(text, text, integer, text[], integer) TO hiringplug_app, hiringplug_ai;

ALTER TABLE server_process DROP CONSTRAINT server_process_name_check;
ALTER TABLE server_process ADD CONSTRAINT server_process_name_check CHECK (name IN ('worker', 'ai-worker', 'speech'));

-- +goose Down
DELETE FROM server_process WHERE name = 'speech';
ALTER TABLE server_process DROP CONSTRAINT server_process_name_check;
ALTER TABLE server_process ADD CONSTRAINT server_process_name_check CHECK (name IN ('worker', 'ai-worker'));
DROP FUNCTION IF EXISTS job_claim_waiting(text, text, integer, text[], integer);
DROP FUNCTION IF EXISTS job_release_worker(text, text);
