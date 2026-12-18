-- NutriTrack AI - Phase 1 Upgrade:
--   * INDB serving sizes + search_text trigram index on ifct_foods
--   * Fiber / sugar / sodium tracking on meal_items & meals
--   * Per-user atomic daily API quota table & RPC
--   * User favorites table with RLS
--   * Updated food search/resolution/logging & daily summary RPCs

CREATE SCHEMA IF NOT EXISTS extensions;

-- 1. Expand ifct_foods with serving metadata and indexed combined search_text
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS serving_unit TEXT;
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS serving_weight_g NUMERIC;
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS search_text TEXT;

CREATE OR REPLACE FUNCTION public.ifct_foods_sync_search_text()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.search_text := LOWER(TRIM(COALESCE(NEW.name, '') || ' ' || COALESCE(array_to_string(NEW.local_names, ' '), '')));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ifct_foods_update_search_text ON public.ifct_foods;
CREATE TRIGGER ifct_foods_update_search_text
  BEFORE INSERT OR UPDATE OF name, local_names ON public.ifct_foods
  FOR EACH ROW
  EXECUTE FUNCTION public.ifct_foods_sync_search_text();

UPDATE public.ifct_foods
SET search_text = LOWER(TRIM(COALESCE(name, '') || ' ' || COALESCE(array_to_string(local_names, ' '), '')))
WHERE search_text IS DISTINCT FROM LOWER(TRIM(COALESCE(name, '') || ' ' || COALESCE(array_to_string(local_names, ' '), '')));

DO $$
BEGIN
  PERFORM set_config('search_path', 'public, extensions', true);
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'ifct_foods_search_text_trgm_idx'
  ) THEN
    CREATE INDEX ifct_foods_search_text_trgm_idx
      ON public.ifct_foods USING GIN (search_text gin_trgm_ops);
  END IF;
END $$;

-- 2. Track fiber (plus optional sugar/sodium) across meal_items & meals
ALTER TABLE public.meal_items ADD COLUMN IF NOT EXISTS fiber_g NUMERIC DEFAULT 0;
ALTER TABLE public.meal_items ADD COLUMN IF NOT EXISTS sugar_g NUMERIC;
ALTER TABLE public.meal_items ADD COLUMN IF NOT EXISTS sodium_mg NUMERIC;
ALTER TABLE public.meals ADD COLUMN IF NOT EXISTS total_fiber_g NUMERIC DEFAULT 0;

CREATE OR REPLACE FUNCTION public.recalculate_meal_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meal_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_meal_id := OLD.meal_id;
  ELSE
    v_meal_id := NEW.meal_id;
  END IF;

  UPDATE public.meals m
  SET
    total_calories  = COALESCE(s.cal, 0),
    total_protein_g = COALESCE(s.pro, 0),
    total_carbs_g   = COALESCE(s.carb, 0),
    total_fat_g     = COALESCE(s.fat, 0),
    total_fiber_g   = COALESCE(s.fib, 0)
  FROM (
    SELECT
      SUM(mi.calories)  AS cal,
      SUM(mi.protein_g) AS pro,
      SUM(mi.carbs_g)   AS carb,
      SUM(mi.fat_g)     AS fat,
      SUM(mi.fiber_g)   AS fib
    FROM public.meal_items mi
    WHERE mi.meal_id = v_meal_id
  ) s
  WHERE m.id = v_meal_id;

  IF TG_OP = 'UPDATE' AND OLD.meal_id IS DISTINCT FROM NEW.meal_id THEN
    UPDATE public.meals m
    SET
      total_calories  = COALESCE(s.cal, 0),
      total_protein_g = COALESCE(s.pro, 0),
      total_carbs_g   = COALESCE(s.carb, 0),
      total_fat_g     = COALESCE(s.fat, 0),
      total_fiber_g   = COALESCE(s.fib, 0)
    FROM (
      SELECT
        SUM(mi.calories)  AS cal,
        SUM(mi.protein_g) AS pro,
        SUM(mi.carbs_g)   AS carb,
        SUM(mi.fat_g)     AS fat,
        SUM(mi.fiber_g)   AS fib
      FROM public.meal_items mi
      WHERE mi.meal_id = OLD.meal_id
    ) s
    WHERE m.id = OLD.meal_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

UPDATE public.meal_items
SET fiber_g = COALESCE(fiber_g, 0)
WHERE fiber_g IS NULL;

UPDATE public.meals
SET total_fiber_g = COALESCE(total_fiber_g, 0)
WHERE total_fiber_g IS NULL;

-- 3. Per-user Edge Function daily quota tracking (service_role only)
CREATE TABLE IF NOT EXISTS public.user_daily_usage (
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date       DATE NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, date)
);

ALTER TABLE public.user_daily_usage ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.check_and_increment_user_api_usage(
  p_user_id     UUID,
  p_date        DATE,
  p_daily_limit INTEGER DEFAULT 60
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_date IS NULL OR p_daily_limit IS NULL OR p_daily_limit <= 0 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.user_daily_usage (user_id, date, call_count)
  VALUES (p_user_id, p_date, 1)
  ON CONFLICT (user_id, date)
  DO UPDATE SET call_count = public.user_daily_usage.call_count + 1
  WHERE public.user_daily_usage.call_count < p_daily_limit;

  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_and_increment_user_api_usage(UUID, DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_user_api_usage(UUID, DATE, INTEGER) TO service_role;

-- 4. User Favorites table + RLS
CREATE TABLE IF NOT EXISTS public.user_favorites (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  food_name         TEXT NOT NULL,
  food_source       TEXT NOT NULL DEFAULT 'ifct',
  food_id           UUID,
  calories_per_100g NUMERIC NOT NULL DEFAULT 0 CHECK (calories_per_100g >= 0),
  protein_per_100g  NUMERIC NOT NULL DEFAULT 0 CHECK (protein_per_100g >= 0),
  carbs_per_100g    NUMERIC NOT NULL DEFAULT 0 CHECK (carbs_per_100g >= 0),
  fat_per_100g      NUMERIC NOT NULL DEFAULT 0 CHECK (fat_per_100g >= 0),
  fiber_per_100g    NUMERIC NOT NULL DEFAULT 0 CHECK (fiber_per_100g >= 0),
  serving_unit      TEXT DEFAULT 'g',
  serving_weight_g  NUMERIC DEFAULT 100 CHECK (serving_weight_g IS NULL OR serving_weight_g > 0),
  created_at        TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_favorites_user_food_uidx
  ON public.user_favorites (user_id, LOWER(TRIM(food_name)));
CREATE INDEX IF NOT EXISTS user_favorites_user_idx
  ON public.user_favorites (user_id, created_at DESC);

ALTER TABLE public.user_favorites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own_favorites" ON public.user_favorites;
CREATE POLICY "own_favorites" ON public.user_favorites
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 5. Recreate RPCs with serving metadata, search_text support, fiber_g, and daily summary
DROP FUNCTION IF EXISTS public.search_all_foods(TEXT);
DROP FUNCTION IF EXISTS public.search_user_foods(TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.resolve_food_nutrition(TEXT);
DROP FUNCTION IF EXISTS public.log_meal_with_items(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB, JSONB);

CREATE FUNCTION public.search_user_foods(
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
AS $$
  WITH q AS (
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
      AND (c.name ILIKE '%' || q.term || '%' OR similarity(LOWER(c.name), q.lterm) >= 0.3)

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
        OR similarity(LOWER(i.name), q.lterm) >= 0.35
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
      AND (u.name ILIKE '%' || q.term || '%' OR similarity(LOWER(u.name), q.lterm) >= 0.35)

    UNION ALL

    SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
           a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
           a.source, 3 AS priority,
           'g'::TEXT AS serving_unit,
           100::NUMERIC AS serving_weight_g,
           similarity(LOWER(a.name), q.lterm) AS sim
    FROM public.ai_generated_foods a, q
    WHERE q.lterm <> ''
      AND (a.name ILIKE '%' || q.term || '%' OR similarity(LOWER(a.name), q.lterm) >= 0.35)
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

CREATE FUNCTION public.search_all_foods(search_term TEXT)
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
AS $$
  SELECT * FROM public.search_user_foods(search_term, 25);
$$;

REVOKE EXECUTE ON FUNCTION public.search_all_foods(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_all_foods(TEXT) TO authenticated, service_role;

CREATE FUNCTION public.resolve_food_nutrition(p_name TEXT)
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
  WHERE LOWER(i.name) = v_norm
     OR EXISTS (SELECT 1 FROM unnest(COALESCE(i.local_names, '{}'::TEXT[])) ln WHERE LOWER(ln) = v_norm)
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
  WHERE similarity(LOWER(i.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(i.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC,
         'usda'::TEXT, 'g'::TEXT, 100::NUMERIC
  FROM public.usda_foods u
  WHERE similarity(LOWER(u.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(u.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
         a.source, 'g'::TEXT, 100::NUMERIC
  FROM public.ai_generated_foods a
  WHERE similarity(LOWER(a.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(a.name), v_norm) DESC, a.times_used DESC
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) TO authenticated, service_role;

CREATE FUNCTION public.log_meal_with_items(
  p_meal_type        TEXT,
  p_logged_at        TIMESTAMPTZ,
  p_day_start        TIMESTAMPTZ,
  p_day_end          TIMESTAMPTZ,
  p_detection_source TEXT,
  p_items            JSONB,
  p_label            JSONB DEFAULT NULL
)
RETURNS TABLE (
  meal_id         UUID,
  total_calories  NUMERIC,
  total_protein_g NUMERIC,
  total_carbs_g   NUMERIC,
  total_fat_g     NUMERIC,
  total_fiber_g   NUMERIC
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id    UUID := auth.uid();
  v_meal_id    UUID;
  v_first_item UUID;
  v_item       JSONB;
  v_item_id    UUID;
  v_meal_type  TEXT := LOWER(COALESCE(p_meal_type, 'snack'));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one meal item is required';
  END IF;

  SELECT m.id
  INTO v_meal_id
  FROM public.meals m
  WHERE m.user_id = v_user_id
    AND m.meal_type = v_meal_type
    AND m.logged_at >= p_day_start
    AND m.logged_at <= p_day_end
  ORDER BY m.logged_at DESC
  LIMIT 1;

  IF v_meal_id IS NULL THEN
    INSERT INTO public.meals (user_id, meal_type, logged_at, detection_source)
    VALUES (v_user_id, v_meal_type, COALESCE(p_logged_at, now()), p_detection_source)
    RETURNING id INTO v_meal_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.meal_items (
      meal_id, food_source, food_id, food_name, quantity, size,
      weight_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg
    ) VALUES (
      v_meal_id,
      COALESCE(v_item ->> 'food_source', 'custom'),
      NULLIF(v_item ->> 'food_id', '')::UUID,
      v_item ->> 'food_name',
      GREATEST(0.01, COALESCE((v_item ->> 'quantity')::NUMERIC, 1)),
      NULLIF(v_item ->> 'size', ''),
      GREATEST(0, COALESCE((v_item ->> 'weight_g')::NUMERIC, 0)),
      GREATEST(0, COALESCE((v_item ->> 'calories')::NUMERIC, 0)),
      GREATEST(0, COALESCE((v_item ->> 'protein_g')::NUMERIC, 0)),
      GREATEST(0, COALESCE((v_item ->> 'carbs_g')::NUMERIC, 0)),
      GREATEST(0, COALESCE((v_item ->> 'fat_g')::NUMERIC, 0)),
      GREATEST(0, COALESCE((v_item ->> 'fiber_g')::NUMERIC, 0)),
      (v_item ->> 'sugar_g')::NUMERIC,
      (v_item ->> 'sodium_mg')::NUMERIC
    )
    RETURNING id INTO v_item_id;

    IF v_first_item IS NULL THEN
      v_first_item := v_item_id;
    END IF;
  END LOOP;

  IF p_label IS NOT NULL AND v_first_item IS NOT NULL THEN
    INSERT INTO public.label_nutrients (
      meal_item_id, energy_kcal, protein_g, carbs_g, fat_g,
      sodium_mg, sugar_g, serving_size, raw_ocr_text
    ) VALUES (
      v_first_item,
      (p_label ->> 'energy_kcal')::NUMERIC,
      (p_label ->> 'protein_g')::NUMERIC,
      (p_label ->> 'carbs_g')::NUMERIC,
      (p_label ->> 'fat_g')::NUMERIC,
      (p_label ->> 'sodium_mg')::NUMERIC,
      (p_label ->> 'sugar_g')::NUMERIC,
      NULLIF(p_label ->> 'serving_size', ''),
      NULLIF(p_label ->> 'raw_ocr_text', '')
    );
  END IF;

  RETURN QUERY
  SELECT m.id, m.total_calories, m.total_protein_g, m.total_carbs_g, m.total_fat_g, m.total_fiber_g
  FROM public.meals m
  WHERE m.id = v_meal_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_meal_with_items(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_meal_with_items(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_daily_nutrition_summary(
  p_start TIMESTAMPTZ,
  p_end   TIMESTAMPTZ,
  p_tz    TEXT DEFAULT 'UTC'
)
RETURNS TABLE (
  day_key    TEXT,
  meal_count INTEGER,
  calories   NUMERIC,
  protein_g  NUMERIC,
  carbs_g    NUMERIC,
  fat_g      NUMERIC,
  fiber_g    NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    TO_CHAR((m.logged_at AT TIME ZONE COALESCE(NULLIF(TRIM(p_tz), ''), 'UTC'))::DATE, 'YYYY-MM-DD') AS day_key,
    COUNT(*)::INTEGER AS meal_count,
    COALESCE(SUM(m.total_calories), 0)::NUMERIC AS calories,
    COALESCE(SUM(m.total_protein_g), 0)::NUMERIC AS protein_g,
    COALESCE(SUM(m.total_carbs_g), 0)::NUMERIC AS carbs_g,
    COALESCE(SUM(m.total_fat_g), 0)::NUMERIC AS fat_g,
    COALESCE(SUM(m.total_fiber_g), 0)::NUMERIC AS fiber_g
  FROM public.meals m
  WHERE m.user_id = auth.uid()
    AND m.logged_at >= p_start
    AND m.logged_at <= p_end
  GROUP BY 1
  ORDER BY 1 ASC;
$$;

REVOKE EXECUTE ON FUNCTION public.get_daily_nutrition_summary(TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_daily_nutrition_summary(TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO authenticated, service_role;
