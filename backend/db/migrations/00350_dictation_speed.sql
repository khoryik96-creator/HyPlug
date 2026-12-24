-- +goose Up
-- Recorded calls read as they are spoken (1.261.0). What read a recording
-- (parakeet: the fast English reader; whisper; both: the fast reader was
-- unsure, and Whisper read it again) and how long that took, so
-- Settings > System can say how fast speech is read. asked_at: when it was
-- last asked to be read (sent, or sent again), which its wait counts from.
ALTER TABLE dictation
  ADD COLUMN reader       text CHECK (reader IN ('parakeet', 'whisper', 'both')),
  ADD COLUMN read_seconds double precision CHECK (read_seconds >= 0),
  ADD COLUMN asked_at     timestamptz NOT NULL DEFAULT now();

-- How fast recordings were read in the last hour, across every company, for
-- the server's checks and its alert email: counts and times only, never what
-- was said or whose it was. waiting: not read for over 90 seconds (one left
-- unread for over 15 minutes is no longer waited for).
-- +goose StatementBegin
CREATE FUNCTION dictation_speed() RETURNS TABLE (
  pieces bigint, waiting bigint, words_after double precision, slowest double precision,
  parakeet_pieces bigint, parakeet_seconds double precision, parakeet_work double precision,
  whisper_pieces bigint, whisper_seconds double precision, whisper_work double precision,
  both_pieces bigint, english_by_whisper bigint
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH recent AS (
    SELECT reader, language, seconds, read_seconds, status, asked_at, finished_at,
           extract(epoch FROM finished_at - asked_at)::double precision AS wait
    FROM dictation WHERE asked_at > now() - interval '1 hour'
  )
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL),
         count(*) FILTER (WHERE status = 'reading' AND asked_at < now() - interval '90 seconds' AND asked_at > now() - interval '15 minutes'),
         percentile_cont(0.5) WITHIN GROUP (ORDER BY wait),
         percentile_cont(0.95) WITHIN GROUP (ORDER BY wait),
         count(*) FILTER (WHERE reader = 'parakeet'),
         coalesce(sum(seconds) FILTER (WHERE reader = 'parakeet' AND read_seconds > 0), 0),
         coalesce(sum(read_seconds) FILTER (WHERE reader = 'parakeet' AND seconds > 0), 0),
         count(*) FILTER (WHERE reader = 'whisper'),
         coalesce(sum(seconds) FILTER (WHERE reader = 'whisper' AND read_seconds > 0), 0),
         coalesce(sum(read_seconds) FILTER (WHERE reader = 'whisper' AND seconds > 0), 0),
         count(*) FILTER (WHERE reader = 'both'),
         count(*) FILTER (WHERE reader = 'whisper' AND language = 'en')
  FROM recent
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION dictation_speed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dictation_speed() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS dictation_speed();
ALTER TABLE dictation DROP COLUMN IF EXISTS asked_at, DROP COLUMN IF EXISTS read_seconds, DROP COLUMN IF EXISTS reader;
