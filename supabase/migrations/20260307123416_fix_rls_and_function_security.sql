-- Enable RLS on label_nutrients (accessible through meal_items join)
ALTER TABLE label_nutrients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own label nutrients" ON label_nutrients;
CREATE POLICY "own label nutrients" ON label_nutrients FOR ALL
  USING (EXISTS (
    SELECT 1 FROM meal_items mi
    JOIN meals m ON m.id = mi.meal_id
    WHERE mi.id = label_nutrients.meal_item_id AND m.user_id = auth.uid()
  ));

-- Enable RLS on api_daily_usage (server-side only, deny all direct client access)
ALTER TABLE api_daily_usage ENABLE ROW LEVEL SECURITY;
-- No client policies: access only via service role / Edge Functions

-- Fix search_path for search_all_foods
CREATE OR REPLACE FUNCTION search_all_foods(search_term TEXT)
RETURNS TABLE (
  id UUID,
  name TEXT,
  calories_per_100g NUMERIC,
  protein_per_100g NUMERIC,
  carbs_per_100g NUMERIC,
  fat_per_100g NUMERIC,
  fiber_per_100g NUMERIC,
  source TEXT
) LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Priority 1: IFCT
  RETURN QUERY
  SELECT i.id, i.name, i.calories_per_100g, i.protein_per_100g, 
         i.carbs_per_100g, i.fat_per_100g, i.fiber_per_100g, 'ifct'::TEXT
  FROM ifct_foods i
  WHERE i.name ILIKE '%' || search_term || '%'
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  
  -- Priority 2: USDA
  RETURN QUERY
  SELECT u.id, u.name, u.calories_per_100g, u.protein_per_100g,
         u.carbs_per_100g, u.fat_per_100g, 0::NUMERIC, 'usda'::TEXT
  FROM usda_foods u
  WHERE u.name ILIKE '%' || search_term || '%'
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  
  -- Priority 3: AI-generated (sorted by usage)
  RETURN QUERY
  SELECT a.id, a.name, a.calories_per_100g, a.protein_per_100g,
         a.carbs_per_100g, a.fat_per_100g, a.fiber_per_100g, a.source
  FROM ai_generated_foods a
  WHERE a.name ILIKE '%' || search_term || '%'
  ORDER BY a.times_used DESC, a.confidence DESC
  LIMIT 1;
  
  RETURN;
END;
$$;

-- Fix search_path for increment_api_usage
CREATE OR REPLACE FUNCTION increment_api_usage(p_provider TEXT, p_date DATE)
RETURNS void LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  INSERT INTO api_daily_usage (date, provider, call_count)
  VALUES (p_date, p_provider, 1)
  ON CONFLICT (date, provider)
  DO UPDATE SET call_count = api_daily_usage.call_count + 1;
END;
$$;;
