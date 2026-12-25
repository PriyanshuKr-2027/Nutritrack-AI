-- Fill only missing portions using NutriTrack's Indian portion defaults.
-- The 100 g nutrition basis is independent of a serving.
UPDATE public.ifct_foods AS f
SET serving_unit = d.unit, serving_weight_g = d.grams
FROM (VALUES
  ('puri','piece',40), ('gulab jamun','piece',60),
  ('white rice (cooked)','serving',200), ('raita','serving',100),
  ('chole masala','serving',150), ('aloo gobhi','serving',150)
) AS d(dish,unit,grams)
WHERE lower(f.name) = d.dish
  AND coalesce(nullif(trim(f.serving_unit),''),'g') = 'g'
  AND coalesce(f.serving_weight_g,100) = 100;
