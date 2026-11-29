-- pipeline: every open application falls under a category it records.
-- 1. Applications from before categories (1.57.0) had none (null: their
--    kind's standard one), so their first move recorded a category change
--    within the same stage (Interview to Interview). Each open one gets the
--    category it falls under: its stage's on the job (when the job's stages
--    name one of its kind), else its kind's standard one (keyed by the kind),
--    else its kind's first. The stage history is untouched: its trigger
--    fires on a change of stage only.
-- 2. Editing a job's stages works out again the category of each open
--    application on it (app_recategorize_job), those the person editing may
--    not see too (another recruiter's candidates, the Bin), for someone who
--    may change pipelines (pipeline:update), without showing them.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
WITH cats AS (
  SELECT c.tenant_id, c.key, c.kind, c.position FROM stage_category c
  UNION ALL
  SELECT t.id, s.key, s.kind, s.position
  FROM tenant t CROSS JOIN (VALUES ('applied', 'applied', 0), ('screening', 'screening', 1), ('submitted', 'submitted', 2),
    ('interview', 'interview', 3), ('interview_2', 'interview', 4), ('interview_final', 'interview', 5),
    ('offer', 'offer', 6), ('placed', 'placed', 7)) AS s (key, kind, position)
  WHERE NOT EXISTS (SELECT 1 FROM stage_category c WHERE c.tenant_id = t.id)
), wanted AS (
  SELECT a.tenant_id, a.id, coalesce(
    (SELECT c.key FROM job_stage_plan p, jsonb_array_elements(p.steps) s, cats c
     WHERE p.tenant_id = a.tenant_id AND p.job_order_id = a.job_order_id AND s->>'key' = a.step AND s->>'stage' = a.stage
       AND c.tenant_id = a.tenant_id AND c.key = s->>'category' AND c.kind = a.stage
     LIMIT 1),
    (SELECT c.key FROM cats c WHERE c.tenant_id = a.tenant_id AND c.kind = a.stage ORDER BY c.key = a.stage DESC, c.position, c.key LIMIT 1)
  ) AS category
  FROM application a
  WHERE a.category IS NULL AND a.stage NOT IN ('rejected', 'withdrawn')
)
UPDATE application a SET category = w.category FROM wanted w
WHERE a.tenant_id = w.tenant_id AND a.id = w.id AND w.category IS NOT NULL;

-- The category of each open application on a job, from what its stage is
-- (p_stages[i], its step p_steps[i]: '' for none, '*' for a step the job no
-- longer has) to its category p_categories[i]. Returns how many changed.
-- +goose StatementBegin
CREATE FUNCTION app_recategorize_job(p_job text, p_stages text[], p_steps text[], p_categories text[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  changed integer;
BEGIN
  IF NOT app_has_permission('pipeline:update') THEN
    RAISE EXCEPTION 'not allowed to change pipelines' USING ERRCODE = '42501';
  END IF;
  WITH m AS (
    SELECT * FROM unnest(p_stages, p_steps, p_categories) AS m (stage, step, category)
  ), wanted AS (
    SELECT a.id, coalesce(
      (SELECT m.category FROM m WHERE m.stage = a.stage AND m.step = coalesce(a.step, '')),
      (SELECT m.category FROM m WHERE m.stage = a.stage AND m.step = '*')) AS category
    FROM application a
    WHERE a.tenant_id = app_current_tenant() AND a.job_order_id = p_job AND a.stage NOT IN ('rejected', 'withdrawn')
  )
  UPDATE application a SET category = w.category FROM wanted w
  WHERE a.tenant_id = app_current_tenant() AND a.id = w.id AND w.category IS NOT NULL AND a.category IS DISTINCT FROM w.category;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION IF EXISTS app_recategorize_job(text, text[], text[], text[]);
