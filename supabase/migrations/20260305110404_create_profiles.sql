
CREATE TABLE profiles (
  id             UUID PRIMARY KEY REFERENCES auth.users(id),
  name           TEXT,
  calorie_goal   INTEGER DEFAULT 2000,
  protein_goal_g INTEGER,
  carbs_goal_g   INTEGER,
  fat_goal_g     INTEGER,
  bmr            INTEGER,
  tdee           INTEGER,
  weight_kg      NUMERIC,
  height_cm      NUMERIC,
  age            INTEGER,
  gender         TEXT CHECK (gender IN ('male','female','other')),
  activity_level TEXT CHECK (activity_level IN ('sedentary','light','moderate','active')),
  goal           TEXT CHECK (goal IN ('lose','maintain','gain')),
  target_weight_kg NUMERIC,
  goal_weeks     INTEGER,
  created_at     TIMESTAMPTZ DEFAULT now()
);
;
