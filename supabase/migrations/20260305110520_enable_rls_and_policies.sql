
-- Enable RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_foods ENABLE ROW LEVEL SECURITY;

-- profiles: users can only access their own profile
CREATE POLICY "own profile" ON profiles FOR ALL USING (id = auth.uid());

-- meals: users can only access their own meals
CREATE POLICY "own meals" ON meals FOR ALL USING (user_id = auth.uid());

-- meal_items: users can only access meal items that belong to their meals
CREATE POLICY "own meal items" ON meal_items FOR ALL
  USING (EXISTS (SELECT 1 FROM meals WHERE meals.id = meal_items.meal_id AND meals.user_id = auth.uid()));

-- custom_foods: users can only access their own custom foods
CREATE POLICY "own custom foods" ON custom_foods FOR ALL USING (user_id = auth.uid());

-- ifct_foods: read-only for all authenticated users
ALTER TABLE ifct_foods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ifct read only" ON ifct_foods FOR SELECT TO authenticated USING (true);

-- usda_foods: read-only for all authenticated users
ALTER TABLE usda_foods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "usda read only" ON usda_foods FOR SELECT TO authenticated USING (true);
;
