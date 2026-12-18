-- NutriTrack AI - Deduplicate ifct_foods cleanly and add verified source provenance metadata

-- 1. Trim leading/trailing whitespace on existing names
UPDATE public.ifct_foods
SET name = TRIM(name)
WHERE name <> TRIM(name);

-- 2. Merge aliases, remap meal_items references, and remove duplicate lowercase names safely
DO $$
BEGIN
  CREATE TEMP TABLE _ifct_groups ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      f.id,
      LOWER(TRIM(f.name)) AS norm_name,
      FIRST_VALUE(f.id) OVER (
        PARTITION BY LOWER(TRIM(f.name))
        ORDER BY
          (EXISTS (
            SELECT 1 FROM public.meal_items mi
            WHERE mi.food_source = 'ifct' AND mi.food_id = f.id
          )) DESC,
          COALESCE(array_length(f.local_names, 1), 0) DESC,
          CASE WHEN COALESCE(f.fiber_per_100g, 0) > 0 THEN 1 ELSE 0 END DESC,
          f.id ASC
      ) AS keeper_id
    FROM public.ifct_foods f
  )
  SELECT id AS old_id, keeper_id, norm_name
  FROM ranked;

  -- Preserve any meal_items foreign reference when consolidating duplicates
  UPDATE public.meal_items mi
  SET food_id = g.keeper_id
  FROM _ifct_groups g
  WHERE mi.food_source = 'ifct'
    AND mi.food_id = g.old_id
    AND g.old_id <> g.keeper_id;

  -- Union local_names across merged rows onto the surviving keeper row
  UPDATE public.ifct_foods keeper
  SET local_names = merged.aliases
  FROM (
    SELECT
      g.keeper_id,
      ARRAY(
        SELECT DISTINCT TRIM(ln)
        FROM _ifct_groups g2
        JOIN public.ifct_foods d ON d.id = g2.old_id
        CROSS JOIN LATERAL unnest(COALESCE(d.local_names, '{}'::TEXT[])) AS ln
        WHERE g2.keeper_id = g.keeper_id
          AND TRIM(ln) <> ''
        ORDER BY 1
      ) AS aliases
    FROM (
      SELECT DISTINCT keeper_id
      FROM _ifct_groups
      WHERE old_id <> keeper_id
    ) g
  ) merged
  WHERE keeper.id = merged.keeper_id;

  -- Remove duplicate non-keeper rows
  DELETE FROM public.ifct_foods f
  USING _ifct_groups g
  WHERE f.id = g.old_id
    AND g.old_id <> g.keeper_id;
END $$;

-- 3. Add provenance metadata columns
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS food_code TEXT;
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS source_ref TEXT NOT NULL DEFAULT 'ifct_curated';
ALTER TABLE public.ifct_foods ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT true;

-- 4. Enforce case-insensitive uniqueness and code uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS ifct_foods_name_lower_uidx
  ON public.ifct_foods (LOWER(TRIM(name)));

CREATE UNIQUE INDEX IF NOT EXISTS ifct_foods_code_uidx
  ON public.ifct_foods (food_code)
  WHERE food_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS ifct_foods_source_ref_idx
  ON public.ifct_foods (source_ref);
