-- USDA foods (optional, can skip pre-seeding with auto-add system)
CREATE TABLE IF NOT EXISTS usda_foods (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              TEXT NOT NULL,
  calories_per_100g NUMERIC,
  protein_per_100g  NUMERIC,
  carbs_per_100g    NUMERIC,
  fat_per_100g      NUMERIC,
  name_search       TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', name)) STORED
);
CREATE INDEX IF NOT EXISTS usda_search ON usda_foods USING GIN (name_search);;
