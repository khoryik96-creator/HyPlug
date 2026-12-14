-- jobadder module (review of 1.196.0):
-- * Opening a JobAdder archive person's page with their pay counts in the
--   log of who was shown a salary (jobadder: the line's candidate_id holds
--   the archive person's id, jap_...).
-- * A note Bring into HyPlug copies from JobAdder is history, not new work:
--   note.imported_from says so ('jobadder'); it is dated as JobAdder dated it
--   (created_at, never later than when it was copied; today when JobAdder
--   gave no date), with an id made from that date (new_id_at), so it sits in
--   date order wherever notes are listed by id. The reports, Catch me up and
--   the rest that count what people did leave such notes out.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement', 'client_link', 'jobadder'));

ALTER TABLE note ADD COLUMN imported_from text CHECK (imported_from IN ('jobadder'));

-- new_id with the time part taken from p_at (not before 1970) instead of
-- the clock: ids made this way sort with others by that moment.
-- +goose StatementBegin
CREATE FUNCTION new_id_at(prefix text, p_at timestamptz) RETURNS text
LANGUAGE plpgsql VOLATILE PARALLEL SAFE AS $$
DECLARE
  alphabet constant text := '0123456789abcdefghjkmnpqrstvwxyz';
  millis bigint := greatest(0, floor(extract(epoch FROM p_at) * 1000));
  rnd bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  bits bit(130);
  result text := '';
BEGIN
  IF prefix !~ '^[a-z]{2,8}$' THEN
    RAISE EXCEPTION 'new_id_at: invalid prefix %', prefix;
  END IF;
  IF p_at IS NULL THEN
    RAISE EXCEPTION 'new_id_at: no time';
  END IF;
  rnd := substring(rnd FROM 1 FOR 6) || substring(rnd FROM 10 FOR 4);
  bits := B'00' || substring(millis::bit(64) FROM 17 FOR 48) || ('x' || encode(rnd, 'hex'))::bit(80);
  FOR i IN 0..25 LOOP
    result := result || substr(alphabet, substring(bits FROM i * 5 + 1 FOR 5)::int + 1, 1);
  END LOOP;
  RETURN prefix || '_' || result;
END
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION IF EXISTS new_id_at(text, timestamptz);
ALTER TABLE note DROP COLUMN IF EXISTS imported_from;
DELETE FROM salary_view WHERE kind = 'jobadder';
ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement', 'client_link'));
