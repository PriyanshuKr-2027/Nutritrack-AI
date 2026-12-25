type Label = { sodium_mg?: number | null; sugar_g?: number | null };
type Item = Label & {
  fiber_g?: number | null;
  quantity?: number | null;
  label_nutrients?: Label | Label[] | null;
};

export function consumedNutrients(item: Item) {
  const label = Array.isArray(item.label_nutrients) ? item.label_nutrients[0] : item.label_nutrients;
  const servings = Number(item.quantity ?? 1);
  return {
    fiber: Number(item.fiber_g ?? 0),
    sugar: Number(item.sugar_g ?? Number(label?.sugar_g ?? 0) * servings),
    sodium: Number(item.sodium_mg ?? Number(label?.sodium_mg ?? 0) * servings),
  };
}

export function nutrientTotals(items: Item[]) {
  let fiber = 0, sugar = 0, sodium = 0;
  for (const item of items) {
    const values = consumedNutrients(item);
    fiber += values.fiber;
    sugar += values.sugar;
    sodium += values.sodium;
  }
  return { fiber: +fiber.toFixed(1), sugar: +sugar.toFixed(1), sodium: Math.round(sodium) };
}
