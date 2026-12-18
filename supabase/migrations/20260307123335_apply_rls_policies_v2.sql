-- RLS: profiles
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own profile" ON profiles;
CREATE POLICY "own profile" ON profiles FOR ALL USING (id = auth.uid());

-- RLS: meals
ALTER TABLE meals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own meals" ON meals;
CREATE POLICY "own meals" ON meals FOR ALL USING (user_id = auth.uid());

-- RLS: meal_items
ALTER TABLE meal_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own meal items" ON meal_items;
CREATE POLICY "own meal items" ON meal_items FOR ALL
  USING (EXISTS (SELECT 1 FROM meals WHERE meals.id = meal_items.meal_id AND meals.user_id = auth.uid()));

-- RLS: ai_generated_foods (community read, authenticated insert)
ALTER TABLE ai_generated_foods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_foods_read_all" ON ai_generated_foods;
DROP POLICY IF EXISTS "ai_foods_insert_authenticated" ON ai_generated_foods;
CREATE POLICY "ai_foods_read_all" ON ai_generated_foods FOR SELECT USING (true);
CREATE POLICY "ai_foods_insert_authenticated" ON ai_generated_foods FOR INSERT 
  WITH CHECK (auth.role() = 'authenticated');;
