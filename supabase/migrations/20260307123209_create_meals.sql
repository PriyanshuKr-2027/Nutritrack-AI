-- Meals
CREATE TABLE IF NOT EXISTS meals (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID REFERENCES profiles(id) ON DELETE CASCADE,
  meal_type        TEXT CHECK (meal_type IN ('breakfast','lunch','dinner','snack')),
  logged_at        DATE NOT NULL,
  total_calories   NUMERIC,
  total_protein_g  NUMERIC,
  total_carbs_g    NUMERIC,
  total_fat_g      NUMERIC,
  detection_source TEXT CHECK (detection_source IN (
    'manual','voice','photo_groq_1','photo_groq_2','photo_groq_3',
    'photo_groq_4','photo_openrouter','label','cache'
  )),
  created_at       TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meals_user_date ON meals (user_id, logged_at DESC);;
