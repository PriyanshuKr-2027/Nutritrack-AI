-- Label scan nutrients (label values stored raw)
CREATE TABLE IF NOT EXISTS label_nutrients (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_item_id UUID REFERENCES meal_items(id) ON DELETE CASCADE,
  energy_kcal  NUMERIC,
  protein_g    NUMERIC,
  carbs_g      NUMERIC,
  fat_g        NUMERIC,
  sodium_mg    NUMERIC,
  sugar_g      NUMERIC,
  serving_size TEXT,
  raw_ocr_text TEXT
);;
