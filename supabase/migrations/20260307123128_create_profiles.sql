-- User profiles
CREATE TABLE IF NOT EXISTS profiles (
  id             UUID PRIMARY KEY REFERENCES auth.users(id),
  name           TEXT,
  calorie_goal   INTEGER DEFAULT 2000,
  protein_goal_g INTEGER,
  carbs_goal_g   INTEGER,
  fat_goal_g     INTEGER,
  created_at     TIMESTAMPTZ DEFAULT now()
);;
