-- NutriTrack AI - Sync March 2026 Live Database to Current App & Edge Function Contract
-- Safe, non-destructive upgrade for project ehbkgvhiexvxzalrzzin:
--   * Preserves existing ifct_foods, usda_foods, profiles, meals, meal_items, and views.
--   * Upgrades meals.logged_at DATE -> TIMESTAMPTZ and adds custom_foods columns.
--   * Fixes profiles.id FK to ON DELETE CASCADE (required by delete-account Edge Function).
--   * Replaces old RLS policies cleanly and restricts ai_generated_foods writes to service_role.
--   * Adds trigram indexes, meal_items totals trigger, and app/edge RPCs.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

-- 1. Ensure profiles.id cascades on auth.users deletion (required by delete-account Edge Function)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'f'
      AND a.attname = 'id'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_id_fkey
  FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Reference catalog upgrades (indexes, defaults, conditional unique constraint)
ALTER TABLE public.ifct_foods ALTER COLUMN fiber_per_100g SET DEFAULT 0;

CREATE INDEX IF NOT EXISTS ifct_foods_name_trgm_idx ON public.ifct_foods USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS usda_foods_name_trgm_idx ON public.usda_foods USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ai_foods_name_trgm_idx ON public.ai_generated_foods USING GIN (name gin_trgm_ops);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.usda_foods'::regclass
      AND contype IN ('u', 'p')
      AND conkey = ARRAY[(
        SELECT attnum FROM pg_attribute
        WHERE attrelid = 'public.usda_foods'::regclass AND attname = 'name'
      )]
  ) AND NOT EXISTS (
    SELECT 1 FROM public.usda_foods GROUP BY name HAVING COUNT(*) > 1
  ) THEN
    ALTER TABLE public.usda_foods ADD CONSTRAINT usda_foods_name_unique UNIQUE (name);
  END IF;
END $$;

ALTER TABLE public.ai_generated_foods ALTER COLUMN protein_per_100g SET DEFAULT 0;
ALTER TABLE public.ai_generated_foods ALTER COLUMN carbs_per_100g SET DEFAULT 0;
ALTER TABLE public.ai_generated_foods ALTER COLUMN fat_per_100g SET DEFAULT 0;
ALTER TABLE public.ai_generated_foods ALTER COLUMN fiber_per_100g SET DEFAULT 0;
ALTER TABLE public.ai_generated_foods ALTER COLUMN times_used SET DEFAULT 1;

-- 3. Upgrade custom_foods with ingredients & serving metadata
ALTER TABLE public.custom_foods ADD COLUMN IF NOT EXISTS ingredients TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.custom_foods ADD COLUMN IF NOT EXISTS serving_unit TEXT DEFAULT 'g';
ALTER TABLE public.custom_foods ADD COLUMN IF NOT EXISTS serving_weight_g NUMERIC DEFAULT 100;

CREATE INDEX IF NOT EXISTS custom_foods_user_idx ON public.custom_foods (user_id);
CREATE INDEX IF NOT EXISTS custom_foods_name_trgm_idx ON public.custom_foods USING GIN (name gin_trgm_ops);

-- 4. Upgrade meals: DATE logged_at -> TIMESTAMPTZ, defaults, and expanded CHECK constraints
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'meals'
      AND column_name = 'logged_at'
      AND data_type = 'date'
  ) THEN
    ALTER TABLE public.meals
      ALTER COLUMN logged_at TYPE TIMESTAMPTZ
      USING COALESCE(created_at, (logged_at::timestamp AT TIME ZONE 'UTC'));
  END IF;
END $$;

ALTER TABLE public.meals ALTER COLUMN logged_at SET DEFAULT now();
ALTER TABLE public.meals ALTER COLUMN total_calories SET DEFAULT 0;
ALTER TABLE public.meals ALTER COLUMN total_protein_g SET DEFAULT 0;
ALTER TABLE public.meals ALTER COLUMN total_carbs_g SET DEFAULT 0;
ALTER TABLE public.meals ALTER COLUMN total_fat_g SET DEFAULT 0;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.meals'::regclass
      AND c.contype = 'c'
      AND a.attname IN ('meal_type', 'detection_source')
  LOOP
    EXECUTE format('ALTER TABLE public.meals DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.meals
  ADD CONSTRAINT meals_meal_type_check
  CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack'));

ALTER TABLE public.meals
  ADD CONSTRAINT meals_detection_source_check
  CHECK (detection_source IS NULL OR detection_source IN (
    'manual', 'voice', 'photo', 'photo_groq_1', 'photo_groq_2',
    'photo_groq_3', 'photo_groq_4', 'photo_openrouter', 'label', 'cache'
  ));

-- 5. Upgrade meal_items CHECK constraint and foreign-key lookup indexes
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.meal_items'::regclass
      AND c.contype = 'c'
      AND a.attname = 'food_source'
  LOOP
    EXECUTE format('ALTER TABLE public.meal_items DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.meal_items
  ADD CONSTRAINT meal_items_food_source_check
  CHECK (food_source IS NULL OR food_source IN (
    'ifct', 'usda', 'ai_generated', 'openfoodfacts', 'custom', 'ocr_label', 'label'
  ));

CREATE INDEX IF NOT EXISTS meal_items_meal_idx ON public.meal_items (meal_id);
CREATE INDEX IF NOT EXISTS label_nutrients_item_idx ON public.label_nutrients (meal_item_id);

-- 6. Triggers & RPC functions
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name)
  VALUES (
    NEW.id,
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data ->> 'name', '')), '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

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
    total_fat_g     = COALESCE(s.fat, 0)
  FROM (
    SELECT
      SUM(mi.calories)  AS cal,
      SUM(mi.protein_g) AS pro,
      SUM(mi.carbs_g)   AS carb,
      SUM(mi.fat_g)     AS fat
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
      total_fat_g     = COALESCE(s.fat, 0)
    FROM (
      SELECT
        SUM(mi.calories)  AS cal,
        SUM(mi.protein_g) AS pro,
        SUM(mi.carbs_g)   AS carb,
        SUM(mi.fat_g)     AS fat
      FROM public.meal_items mi
      WHERE mi.meal_id = OLD.meal_id
    ) s
    WHERE m.id = OLD.meal_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS meal_items_recalc_totals ON public.meal_items;
CREATE TRIGGER meal_items_recalc_totals
  AFTER INSERT OR UPDATE OR DELETE ON public.meal_items
  FOR EACH ROW
  EXECUTE FUNCTION public.recalculate_meal_totals();

CREATE OR REPLACE FUNCTION public.increment_api_usage(p_provider TEXT, p_date DATE)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.api_daily_usage (date, provider, call_count)
  VALUES (p_date, p_provider, 1)
  ON CONFLICT (date, provider)
  DO UPDATE SET call_count = public.api_daily_usage.call_count + 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.increment_api_usage(TEXT, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_api_usage(TEXT, DATE) TO service_role;

CREATE OR REPLACE FUNCTION public.increment_food_usage(p_food_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.ai_generated_foods
  SET times_used = times_used + 1,
      updated_at = now()
  WHERE id = p_food_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.increment_food_usage(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_food_usage(UUID) TO service_role;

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
  source            TEXT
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
           similarity(LOWER(c.name), q.lterm) AS sim
    FROM public.custom_foods c, q
    WHERE q.lterm <> ''
      AND c.user_id = auth.uid()
      AND (c.name ILIKE '%' || q.term || '%' OR similarity(LOWER(c.name), q.lterm) >= 0.3)

    UNION ALL

    SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
           i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0),
           'ifct'::TEXT AS source, 1 AS priority,
           similarity(LOWER(i.name), q.lterm) AS sim
    FROM public.ifct_foods i, q
    WHERE q.lterm <> ''
      AND (
        i.name ILIKE '%' || q.term || '%'
        OR EXISTS (SELECT 1 FROM unnest(COALESCE(i.local_names, '{}'::TEXT[])) ln WHERE ln ILIKE '%' || q.term || '%')
        OR similarity(LOWER(i.name), q.lterm) >= 0.35
      )

    UNION ALL

    SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
           u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC AS fiber_per_100g,
           'usda'::TEXT AS source, 2 AS priority,
           similarity(LOWER(u.name), q.lterm) AS sim
    FROM public.usda_foods u, q
    WHERE q.lterm <> ''
      AND (u.name ILIKE '%' || q.term || '%' OR similarity(LOWER(u.name), q.lterm) >= 0.35)

    UNION ALL

    SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
           a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0),
           a.source, 3 AS priority,
           similarity(LOWER(a.name), q.lterm) AS sim
    FROM public.ai_generated_foods a, q
    WHERE q.lterm <> ''
      AND (a.name ILIKE '%' || q.term || '%' OR similarity(LOWER(a.name), q.lterm) >= 0.35)
  )
  SELECT m.id, m.name, m.calories_per_100g, m.protein_per_100g,
         m.carbs_per_100g, m.fat_per_100g, m.fiber_per_100g, m.source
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
  source            TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
DECLARE
  v_norm TEXT := LOWER(TRIM(COALESCE(p_name, '')));
BEGIN
  IF v_norm = '' THEN
    RETURN;
  END IF;

  -- Exact match priority: IFCT -> USDA -> AI generated
  RETURN QUERY
  SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
         i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0), 'ifct'::TEXT
  FROM public.ifct_foods i
  WHERE LOWER(i.name) = v_norm
     OR EXISTS (SELECT 1 FROM unnest(COALESCE(i.local_names, '{}'::TEXT[])) ln WHERE LOWER(ln) = v_norm)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC, 'usda'::TEXT
  FROM public.usda_foods u
  WHERE LOWER(u.name) = v_norm
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0), a.source
  FROM public.ai_generated_foods a
  WHERE LOWER(a.name) = v_norm
  ORDER BY a.times_used DESC, a.confidence DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- High-threshold trigram fallback (prevents loose substring collisions)
  RETURN QUERY
  SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g,
         i.carbs_per_100g, i.fat_per_100g, COALESCE(i.fiber_per_100g, 0), 'ifct'::TEXT
  FROM public.ifct_foods i
  WHERE similarity(LOWER(i.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(i.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC, 'usda'::TEXT
  FROM public.usda_foods u
  WHERE similarity(LOWER(u.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(u.name), v_norm) DESC
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, COALESCE(a.fiber_per_100g, 0), a.source
  FROM public.ai_generated_foods a
  WHERE similarity(LOWER(a.name), v_norm) >= 0.6
  ORDER BY similarity(LOWER(a.name), v_norm) DESC, a.times_used DESC
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_food_nutrition(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_all_foods(search_term TEXT)
RETURNS TABLE (
  id                UUID,
  name              TEXT,
  calories_per_100g NUMERIC,
  protein_per_100g  NUMERIC,
  carbs_per_100g    NUMERIC,
  fat_per_100g      NUMERIC,
  fiber_per_100g    NUMERIC,
  source            TEXT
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

CREATE OR REPLACE FUNCTION public.log_meal_with_items(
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
  total_fat_g     NUMERIC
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
      weight_g, calories, protein_g, carbs_g, fat_g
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
      GREATEST(0, COALESCE((v_item ->> 'fat_g')::NUMERIC, 0))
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
  SELECT m.id, m.total_calories, m.total_protein_g, m.total_carbs_g, m.total_fat_g
  FROM public.meals m
  WHERE m.id = v_meal_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_meal_with_items(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_meal_with_items(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, JSONB, JSONB) TO authenticated, service_role;

-- 7. Backfill any existing meals whose totals need syncing
UPDATE public.meals m
SET
  total_calories  = COALESCE(s.cal, 0),
  total_protein_g = COALESCE(s.pro, 0),
  total_carbs_g   = COALESCE(s.carb, 0),
  total_fat_g     = COALESCE(s.fat, 0)
FROM (
  SELECT
    mi.meal_id,
    SUM(mi.calories)  AS cal,
    SUM(mi.protein_g) AS pro,
    SUM(mi.carbs_g)   AS carb,
    SUM(mi.fat_g)     AS fat
  FROM public.meal_items mi
  GROUP BY mi.meal_id
) s
WHERE m.id = s.meal_id;

UPDATE public.meals
SET
  total_calories  = COALESCE(total_calories, 0),
  total_protein_g = COALESCE(total_protein_g, 0),
  total_carbs_g   = COALESCE(total_carbs_g, 0),
  total_fat_g     = COALESCE(total_fat_g, 0)
WHERE total_calories IS NULL
   OR total_protein_g IS NULL
   OR total_carbs_g IS NULL
   OR total_fat_g IS NULL;

-- 8. Tighten and standardize RLS policies (removing legacy spaced names and open client insert)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own profile" ON public.profiles;
DROP POLICY IF EXISTS "own_profile" ON public.profiles;
CREATE POLICY "own_profile" ON public.profiles
  FOR ALL USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own meals" ON public.meals;
DROP POLICY IF EXISTS "own_meals" ON public.meals;
CREATE POLICY "own_meals" ON public.meals
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

ALTER TABLE public.meal_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own meal items" ON public.meal_items;
DROP POLICY IF EXISTS "own_meal_items" ON public.meal_items;
CREATE POLICY "own_meal_items" ON public.meal_items
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.meals m
      WHERE m.id = meal_items.meal_id AND m.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.meals m
      WHERE m.id = meal_items.meal_id AND m.user_id = auth.uid()
    )
  );

ALTER TABLE public.label_nutrients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own label nutrients" ON public.label_nutrients;
DROP POLICY IF EXISTS "own_label_nutrients" ON public.label_nutrients;
CREATE POLICY "own_label_nutrients" ON public.label_nutrients
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.meal_items mi
      JOIN public.meals m ON m.id = mi.meal_id
      WHERE mi.id = label_nutrients.meal_item_id AND m.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.meal_items mi
      JOIN public.meals m ON m.id = mi.meal_id
      WHERE mi.id = label_nutrients.meal_item_id AND m.user_id = auth.uid()
    )
  );

ALTER TABLE public.custom_foods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own custom foods" ON public.custom_foods;
DROP POLICY IF EXISTS "own_custom_foods" ON public.custom_foods;
CREATE POLICY "own_custom_foods" ON public.custom_foods
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

ALTER TABLE public.ifct_foods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ifct read only" ON public.ifct_foods;
DROP POLICY IF EXISTS "ifct_read_authenticated" ON public.ifct_foods;
CREATE POLICY "ifct_read_authenticated" ON public.ifct_foods
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.usda_foods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "usda read only" ON public.usda_foods;
DROP POLICY IF EXISTS "usda_read_authenticated" ON public.usda_foods;
CREATE POLICY "usda_read_authenticated" ON public.usda_foods
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.ai_generated_foods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_foods_read_all" ON public.ai_generated_foods;
DROP POLICY IF EXISTS "ai_foods_insert_authenticated" ON public.ai_generated_foods;
CREATE POLICY "ai_foods_read_all" ON public.ai_generated_foods
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.api_daily_usage ENABLE ROW LEVEL SECURITY;
