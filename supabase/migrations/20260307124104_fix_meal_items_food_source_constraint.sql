-- Fix food_source CHECK to include 'ai_generated' (replacing old 'custom')
ALTER TABLE meal_items 
  DROP CONSTRAINT IF EXISTS meal_items_food_source_check;

ALTER TABLE meal_items 
  ADD CONSTRAINT meal_items_food_source_check 
  CHECK (food_source IN ('ifct', 'usda', 'ai_generated', 'label'));;
