-- Search the full history before taking a page. Return all foods for each matched meal.
CREATE FUNCTION public.meal_history_page(
  p_search text, p_type text, p_start timestamptz, p_end timestamptz,
  p_before timestamptz, p_before_id uuid
) RETURNS TABLE(id uuid, meal_type text, logged_at timestamptz, total_calories numeric, meal_items jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT m.id, m.meal_type, m.logged_at, m.total_calories,
    (SELECT jsonb_agg(jsonb_build_object('food_name', i.food_name, 'calories', i.calories) ORDER BY i.id)
     FROM meal_items i WHERE i.meal_id = m.id)
  FROM meals m
  WHERE m.user_id = auth.uid()
    AND (p_type IS NULL OR m.meal_type = p_type)
    AND (p_start IS NULL OR m.logged_at >= p_start)
    AND (p_end IS NULL OR m.logged_at <= p_end)
    AND (p_before IS NULL OR (m.logged_at, m.id) < (p_before, p_before_id))
    AND (p_search = '' OR EXISTS (
      SELECT 1 FROM meal_items i WHERE i.meal_id = m.id
        AND strpos(lower(i.food_name), lower(p_search)) > 0
    ))
  ORDER BY m.logged_at DESC, m.id DESC LIMIT 20;
$$;

-- A single scalar JSON result gives every collection the same snapshot and avoids row caps.
CREATE FUNCTION public.export_nutrition_data() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'profile', to_jsonb(p),
    'exported_at', now(),
    'custom_foods', COALESCE((SELECT jsonb_agg(c ORDER BY c.id) FROM custom_foods c WHERE c.user_id = p.id), '[]'),
    'user_favorites', COALESCE((SELECT jsonb_agg(f ORDER BY f.id) FROM user_favorites f WHERE f.user_id = p.id), '[]'),
    'meals', COALESCE((
      SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object('meal_items', COALESCE((
        SELECT jsonb_agg(to_jsonb(i) || jsonb_build_object('label_nutrients', COALESCE((
          SELECT jsonb_agg(l ORDER BY l.id) FROM label_nutrients l WHERE l.meal_item_id = i.id
        ), '[]')) ORDER BY i.id)
        FROM meal_items i WHERE i.meal_id = m.id
      ), '[]')) ORDER BY m.logged_at, m.id)
      FROM meals m WHERE m.user_id = p.id
    ), '[]')
  ) FROM profiles p WHERE p.id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.meal_history_page, public.export_nutrition_data FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meal_history_page, public.export_nutrition_data TO authenticated;
