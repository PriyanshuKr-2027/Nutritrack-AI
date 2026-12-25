ALTER TABLE public.profiles ADD COLUMN onboarding_completed boolean NOT NULL DEFAULT false;
-- Old completed plans persisted these fields together. A default calorie goal alone proves nothing.
UPDATE public.profiles SET onboarding_completed = true
WHERE bmr > 0 AND tdee > 0 AND age > 0 AND height_cm > 0 AND weight_kg > 0 AND goal IS NOT NULL;

-- Keep the old signature for existing clients. log_meal_once still deduplicates retries.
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

  INSERT INTO public.meals (user_id, meal_type, logged_at, detection_source)
    VALUES (v_user_id, v_meal_type, COALESCE(p_logged_at, now()), p_detection_source)
    RETURNING id INTO v_meal_id;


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
