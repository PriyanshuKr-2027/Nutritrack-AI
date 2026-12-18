-- IFCT Indian foods (pre-seeded, 528 foods)
CREATE TABLE IF NOT EXISTS ifct_foods (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              TEXT NOT NULL,
  local_names       TEXT[],
  calories_per_100g NUMERIC,
  protein_per_100g  NUMERIC,
  carbs_per_100g    NUMERIC,
  fat_per_100g      NUMERIC,
  fiber_per_100g    NUMERIC,
  name_search       TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', name)) STORED
);
CREATE INDEX IF NOT EXISTS ifct_search ON ifct_foods USING GIN (name_search);;
