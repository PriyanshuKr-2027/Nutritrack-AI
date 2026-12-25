-- Return one row so the API's page limit cannot truncate long streaks.
CREATE FUNCTION public.meal_activity_stats(p_today date, p_tz text)
RETURNS TABLE(logged_days text[], total_meals bigint, avg_calories numeric)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public AS $$
  WITH days AS (
    SELECT (m.logged_at AT TIME ZONE p_tz)::date AS local_date,
           count(*) AS meal_count,
           sum(CASE WHEN m.logged_at >= ((p_today - 6)::timestamp AT TIME ZONE p_tz)
                    THEN COALESCE(NULLIF(m.total_calories, 0),
                      (SELECT sum(i.calories) FROM meal_items i WHERE i.meal_id = m.id), 0)
               END) AS calories
    FROM meals m
    WHERE m.user_id = auth.uid()
      AND m.logged_at < ((p_today + 1)::timestamp AT TIME ZONE p_tz)
    GROUP BY 1
  )
  SELECT COALESCE(array_agg(to_char(local_date, 'YYYY-MM-DD') ORDER BY local_date), '{}'::text[]),
         COALESCE(sum(meal_count), 0)::bigint, COALESCE(avg(calories), 0)
  FROM days;
$$;
REVOKE EXECUTE ON FUNCTION public.meal_activity_stats(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meal_activity_stats(date, text) TO authenticated, service_role;

-- Use the existing name and search_text trigram indexes for candidate selection.
-- Keep scalar similarity checks for the original per-source cutoffs and ranking.
CREATE INDEX IF NOT EXISTS usda_foods_lower_name_idx ON public.usda_foods (lower(name));
CREATE INDEX IF NOT EXISTS ai_foods_lower_name_idx ON public.ai_generated_foods (lower(name));

CREATE OR REPLACE FUNCTION public.search_user_foods(
  p_term  TEXT,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  id                UUID,
  name              TEXT,
  calories_per_100g NUMERIC,
  protein_per_100g  NUMERIC,
  carbs_per_100g    NUMERIC,
  fat_per_100g      NUMERIC,
  fiber_per_100g    NUMERIC,
  source            TEXT,
  serving_unit      TEXT,
  serving_weight_g  NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
SET pg_trgm.similarity_threshold = '0.3'
AS $$
  WITH q AS NOT MATERIALIZED (
    SELECT TRIM(COALESCE(p_term, '')) AS term,
           LOWER(TRIM(COALESCE(p_term, ''))) AS lterm
  ),
  matches AS (
    SELECT c.id, c.name, c.calories_per_100g, c.protein_per_100g,
           c.carbs_per_100g, c.fat_per_100g, 0::NUMERIC AS fiber_per_100g,
           'custom'::TEXT AS source, 0 AS priority,
           COALESCE(NULLIF(TRIM(c.serving_unit), ''), 'g') AS serving_unit,
           COALESCE(c.serving_weight_g, 100)::NUMERIC AS serving_weight_g,
           similarity(LOWER(c.name), q.lterm) AS sim
    FROM public.custom_foods c, q
    WHERE q.lterm <> ''
      AND c.user_id = auth.uid()
      AND (c.name ILIKE '%' || q.term || '%' OR (c.name % q.lterm AND similarity(LOWER(c.name), q.lterm) >= 0.3))

    UNION ALL

    SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
           i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0),
           'ifct'::TEXT AS source, 1 AS priority,
           COALESCE(NULLIF(TRIM(i.serving_unit), ''), 'g') AS serving_unit,
           COALESCE(i.serving_weight_g, 100)::NUMERIC AS serving_weight_g,
           similarity(LOWER(i.name), q.lterm) AS sim
    FROM public.ifct_foods i, q
    WHERE q.lterm <> ''
      AND (
        i.search_text ILIKE '%' || q.lterm || '%'
        OR (i.name % q.lterm AND similarity(LOWER(i.name), q.lterm) >= 0.35)
      )

    UNION ALL

    SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
           u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC AS fiber_per_100g,
           'usda'::TEXT AS source, 2 AS priority,
           'g'::TEXT AS serving_unit,
           100::NUMERIC AS serving_weight_g,
           similarity(LOWER(u.name), q.lterm) AS sim
    FROM public.usda_foods u, q
    WHERE q.lterm <> ''
      AND (u.name ILIKE '%' || q.term || '%' OR (u.name % q.lterm AND similarity(LOWER(u.name), q.lterm) >= 0.35))

    UNION ALL

    SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
           a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
           a.source, 3 AS priority,
           'g'::TEXT AS serving_unit,
           100::NUMERIC AS serving_weight_g,
           similarity(LOWER(a.name), q.lterm) AS sim
    FROM public.ai_generated_foods a, q
    WHERE q.lterm <> ''
      AND (a.name ILIKE '%' || q.term || '%' OR (a.name % q.lterm AND similarity(LOWER(a.name), q.lterm) >= 0.35))
  )
  SELECT m.id, m.name, m.calories_per_100g, m.protein_per_100g,
         m.carbs_per_100g, m.fat_per_100g, m.fiber_per_100g, m.source,
         m.serving_unit, m.serving_weight_g
  FROM matches m, q
  ORDER BY
    CASE WHEN LOWER(m.name) = q.lterm THEN 0
         WHEN LOWER(m.name) LIKE q.lterm || '%' THEN 1
         ELSE 2 END,
    m.priority ASC,
    m.sim DESC,
    m.name ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 100));
$$;

REVOKE EXECUTE ON FUNCTION public.search_user_foods(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_user_foods(TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_food_nutrition(p_name TEXT)
RETURNS TABLE (
  id                UUID,
  name              TEXT,
  calories_per_100g NUMERIC,
  protein_per_100g  NUMERIC,
  carbs_per_100g    NUMERIC,
  fat_per_100g      NUMERIC,
  fiber_per_100g    NUMERIC,
  source            TEXT,
  serving_unit      TEXT,
  serving_weight_g  NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
SET pg_trgm.similarity_threshold = '0.6'
AS $$
DECLARE
  v_norm  TEXT := LOWER(TRIM(COALESCE(p_name, '')));
  v_regex TEXT;
BEGIN
  IF v_norm = '' THEN
    RETURN;
  END IF;

  -- 1. Exact match priority: IFCT name/aliases -> USDA -> AI generated
  RETURN QUERY
  SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
         i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0),
         'ifct'::TEXT,
         COALESCE(NULLIF(TRIM(i.serving_unit), ''), 'g'),
         COALESCE(i.serving_weight_g, 100)::NUMERIC
  FROM public.ifct_foods i
  WHERE i.search_text LIKE '%' || v_norm || '%' ESCAPE ''
    AND (LOWER(i.name) = v_norm OR EXISTS (
      SELECT 1 FROM unnest(i.local_names) ln WHERE LOWER(ln) = v_norm
    ))
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC,
         'usda'::TEXT, 'g'::TEXT, 100::NUMERIC
  FROM public.usda_foods u
  WHERE LOWER(u.name) = v_norm
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
         a.source, 'g'::TEXT, 100::NUMERIC
  FROM public.ai_generated_foods a
  WHERE LOWER(a.name) = v_norm
  ORDER BY a.times_used DESC, a.confidence DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Whole-word / phrase boundary match inside Indian names (>= 3 chars prevents short noise)
  IF LENGTH(v_norm) >= 3 THEN
    v_regex := '\m' || regexp_replace(v_norm, '([^a-zA-Z0-9\s])', '\\\1', 'g') || '\M';
    RETURN QUERY
    SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
           i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0),
           'ifct'::TEXT,
           COALESCE(NULLIF(TRIM(i.serving_unit), ''), 'g'),
           COALESCE(i.serving_weight_g, 100)::NUMERIC
    FROM public.ifct_foods i
    WHERE i.search_text ILIKE '%' || v_norm || '%'
      AND i.search_text ~* v_regex
    ORDER BY
      CASE WHEN LOWER(i.name) ~* v_regex THEN 0 ELSE 1 END,
      CASE WHEN i.name ILIKE '%cooked%' THEN 0 ELSE 1 END,
      LENGTH(i.name) ASC
    LIMIT 1;
    IF FOUND THEN RETURN; END IF;
  END IF;

  -- 3. High-threshold trigram fallback
  RETURN QUERY
  SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
         i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0),
         'ifct'::TEXT,
         COALESCE(NULLIF(TRIM(i.serving_unit), ''), 'g'),
         COALESCE(i.serving_weight_g, 100)::NUMERIC
  FROM public.ifct_foods i
  WHERE i.name % v_norm AND similarity(LOWER(i.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(i.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC,
         'usda'::TEXT, 'g'::TEXT, 100::NUMERIC
  FROM public.usda_foods u
  WHERE u.name % v_norm AND similarity(LOWER(u.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(u.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
         a.source, 'g'::TEXT, 100::NUMERIC
  FROM public.ai_generated_foods a
  WHERE a.name % v_norm AND similarity(LOWER(a.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(a.name), v_norm) DESC, a.times_used DESC
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) TO authenticated, service_role;
