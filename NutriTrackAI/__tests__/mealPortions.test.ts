import { nutrientTotals } from '../lib/nutrientTotals';
import { afterEach, expect, it, vi } from 'vitest';
import { lookupBarcode } from '../lib/barcodeScanner';
import { buildFoodItemFromDetected, consumedGrams, parseGramInput, withGramPortion } from '../lib/nutritionLookup';

vi.mock('../lib/supabase', () => ({ supabase: {} }));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['30g', 30],
  ['1 bar (30 g)', 30],
  ['150 g', 150],
  ['100g', 100],
  ['250ml', 100],
  ['2 x 30g', 100],
  ['one pack', 100],
] as const)('normalizes barcode nutrients for %s', async (serving, mass) => {
  const product = {
    serving_size: serving,
    nutriments: {
      'energy-kcal_100g': 400, proteins_100g: 10, carbohydrates_100g: 50,
      fat_100g: 20, sugars_100g: 5, sodium_100g: 0.2,
    },
  };
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ status: 1, product }) }));
  expect(await lookupBarcode('12345678')).toMatchObject({
    servingSize: `${mass}g`, calories: String(4 * mass), protein: String(mass / 10),
    carbs: String(mass / 2), fat: String(mass / 5), sugar: String(mass / 20), sodium: String(2 * mass),
  });
});

it('uses the same mass for calories, protein and storage after gram edits', () => {
  const item = buildFoodItemFromDetected({
    name: 'Dal', portion: '250g', calories_per_100g: 200, protein_per_100g: 10,
    carbs_per_100g: 20, fat_per_100g: 5, source: 'ifct', confidence: 1,
  });
  const edited = withGramPortion(item, 135);
  expect(edited.quantity).toBeCloseTo(0.54);
  expect(edited.calories).toBe(270);
  expect(consumedGrams(edited) * edited.protein_per_100g / 100).toBe(13.5);
  expect(consumedGrams(withGramPortion(item, 0.25))).toBe(0.25);
  expect(parseGramInput('0,25')).toBe(0.25);
  for (const input of ['', '0', '-10', '5001', '1.2.3', '12g']) {
    expect(parseGramInput(input)).toBeNull();
  }
});


it('counts consumed nutrients once and scales only missing legacy values', () => {
  const label = { sugar_g: 4, sodium_mg: 200 };
  expect(nutrientTotals([
    { quantity: 2, fiber_g: 0.4, sugar_g: 8, sodium_mg: 400, label_nutrients: [label] },
    { quantity: 2, fiber_g: 0.4, sugar_g: null, sodium_mg: null, label_nutrients: label },
    { quantity: 2, fiber_g: 0.4, sugar_g: 0, sodium_mg: 0, label_nutrients: label },
  ])).toEqual({ fiber: 1.2, sugar: 16, sodium: 800 });
});
