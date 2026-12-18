-- Meal items
CREATE TABLE IF NOT EXISTS meal_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_id           UUID REFERENCES meals(id) ON DELETE CASCADE,
  food_source       TEXT CHECK (food_source IN ('ifct','usda','ai_generated','label')),
  food_id           UUID,
  food_name         TEXT NOT NULL,
  quantity          NUMERIC NOT NULL DEFAULT 1,
  size              TEXT CHECK (size IN ('small','medium','large')),
  weight_g          NUMERIC,
  calories          NUMERIC NOT NULL,
  protein_g         NUMERIC,
  carbs_g           NUMERIC,
  fat_g             NUMERIC
);;
