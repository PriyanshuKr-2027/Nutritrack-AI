-- Helper function: Search all food tables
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
) LANGUAGE plpgsql AS $$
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
$$;;
