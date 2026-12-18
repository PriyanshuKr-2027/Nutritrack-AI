-- AI-generated foods (NEW - auto-populated from user detections)
CREATE TABLE IF NOT EXISTS ai_generated_foods (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              TEXT NOT NULL UNIQUE,
  calories_per_100g NUMERIC NOT NULL,
  protein_per_100g  NUMERIC DEFAULT 0,
  carbs_per_100g    NUMERIC DEFAULT 0,
  fat_per_100g      NUMERIC DEFAULT 0,
  fiber_per_100g    NUMERIC DEFAULT 0,
  source            TEXT NOT NULL CHECK (source IN ('openfoodfacts', 'ai_generated')),
  confidence        NUMERIC DEFAULT 0.85 CHECK (confidence >= 0 AND confidence <= 1),
  times_used        INTEGER DEFAULT 0,
  created_at        TIMESTAMPTZ DEFAULT now(),
  updated_at        TIMESTAMPTZ DEFAULT now(),
  name_search       TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', name)) STORED
);
CREATE INDEX IF NOT EXISTS ai_foods_search ON ai_generated_foods USING GIN (name_search);
CREATE INDEX IF NOT EXISTS ai_foods_usage ON ai_generated_foods (times_used DESC);;
