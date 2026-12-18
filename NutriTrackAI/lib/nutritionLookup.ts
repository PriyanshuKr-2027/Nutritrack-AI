// lib/nutritionLookup.ts
// Client-side nutrition lookup + FoodItem builder for MultiItemConfirmView.

import { supabase } from './supabase';

// ─── DetectedFoodItem ─────────────────────────────────────────────────────────

export interface DetectedFoodItem {
  name: string;
  portion: string;               // e.g. "1 katori (150g)" or "2 rotis (90g)"
  quantity?: number;             // explicit count returned by voice/vision
  size?: string | null;
  calories_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g?: number;
  source: 'ifct' | 'usda' | 'ai_generated' | 'openfoodfacts';
  confidence: number;
}

// ─── Indian portion defaults ──────────────────────────────────────────────────
// Default serving weight in grams (for 1 unit).

export const DEFAULT_PORTION_WEIGHT_G = 100;

export const INDIAN_PORTION_DEFAULTS: Record<string, number> = {
  'rice bran oil': 15,
  'gulab jamun':   60,
  'chole bhature': 250,
  'curd rice':     200,
  'pav bhaji':     250,
  'aloo tikki':    80,
  'dal':           150,
  'daal':          150,
  'chawal':        200,
  'rice':          200,
  'roti':          45,
  'chapati':       45,
  'paratha':       80,
  'naan':          90,
  'bhatura':       100,
  'bhature':       100,
  'puri':          40,
  'samosa':        90,
  'dosa':          100,
  'idli':          60,
  'vada':          50,
  'biryani':       250,
  'pulao':         200,
  'khichdi':       200,
  'raita':         100,
  'papad':         12,
  'dhokla':        60,
  'pakoda':        50,
  'pakode':        50,
  'pakora':        50,
  'jalebi':        60,
  'kheer':         150,
  'halwa':         100,
  'ladoo':         50,
  'laddu':         50,
  'sabzi':         150,
  'curry':         150,
  'chai':          150,
  'tea':           150,
  'coffee':        150,
  'milk':          200,
  'curd':          100,
  'dahi':          100,
  'paneer':        100,
  'chocolate':     40,
  'oil':           15,
  'ghee':          15,
  'butter':        15,
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Longest phrase first, matched on word boundaries so "daliya" != "dal" and "licorice" != "rice".
const PORTION_MATCHERS: Array<{ regex: RegExp; grams: number }> = Object.entries(
  INDIAN_PORTION_DEFAULTS,
)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([key, grams]) => ({
    regex: new RegExp(`\\b${escapeRegex(key)}\\b`, 'i'),
    grams,
  }));

/** Return default serving weight (g) for a single unit of a food name. */
export function getPortionDefault(foodName: string): number {
  const normalized = (foodName || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return DEFAULT_PORTION_WEIGHT_G;

  for (const { regex, grams } of PORTION_MATCHERS) {
    if (regex.test(normalized)) return grams;
  }
  return DEFAULT_PORTION_WEIGHT_G;
}

// ─── Portion string parser ────────────────────────────────────────────────────

export interface ParsedPortion {
  quantity: number;
  unitWeightG: number;
}

export function parsePortionHint(
  foodName: string,
  portion?: string,
  explicitQty?: number,
): ParsedPortion {
  const raw = (portion || '').trim();

  let quantity =
    typeof explicitQty === 'number' && Number.isFinite(explicitQty) && explicitQty > 0
      ? explicitQty
      : 0;

  if (quantity <= 0 && raw) {
    const qtyMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(?!g\b|gm\b|gms\b|grams?\b|ml\b)/i);
    if (qtyMatch) {
      const parsed = parseFloat(qtyMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) quantity = parsed;
    }
  }
  if (quantity <= 0) quantity = 1;

  // Prefer explicit gram/ml measurement inside parentheses, e.g. "2 rotis (90g)" or "(150 ml)".
  let totalWeightG = 0;
  if (raw) {
    const parenMatch = raw.match(/\((\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams?|ml)\)/i);
    const bareMatch = !parenMatch
      ? raw.match(/^(\d+(?:\.\d+)?)\s*(?:g|gm|gms|grams?|ml)\b/i)
      : null;
    const match = parenMatch || bareMatch;
    if (match) {
      const w = parseFloat(match[1]);
      if (Number.isFinite(w) && w > 0) totalWeightG = w;
    }
  }

  if (totalWeightG > 0) {
    return {
      quantity,
      unitWeightG: Math.round((totalWeightG / quantity) * 10) / 10,
    };
  }

  return {
    quantity,
    unitWeightG: getPortionDefault(foodName),
  };
}

// ─── FoodItem ─────────────────────────────────────────────────────────────────

export interface FoodItem {
  id: string;
  name: string;
  image: string;
  quantity: number;        // number of servings (supports 0.5 step)
  calories: number;        // Math.round((defaultWeight * quantity / 100) * calories_per_100g)
  caloriesPerUnit: number; // cals at quantity=1
  unit: string;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  calories_per_100g: number;
  defaultWeight: number;   // g per 1 unit
  food_source: 'ifct' | 'usda' | 'ai_generated' | 'openfoodfacts' | 'custom';
}

let idCounter = 0;
export function createUniqueFoodId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now()}_${idCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

// ─── Food category → thumbnail mapping ───────────────────────────────────────

const FOOD_IMAGES: Record<string, string> = {
  dal:     'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=200',
  rice:    'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?w=200',
  roti:    'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=200',
  biryani: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=200',
  samosa:  'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=200',
  dosa:    'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=200',
};
const DEFAULT_FOOD_IMAGE =
  'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200';

export function getFoodImage(name: string): string {
  const lower = (name || '').toLowerCase();
  for (const [key, url] of Object.entries(FOOD_IMAGES)) {
    if (new RegExp(`\\b${key}\\b`, 'i').test(lower)) return url;
  }
  return DEFAULT_FOOD_IMAGE;
}

// ─── Build FoodItem from DetectedFoodItem ─────────────────────────────────────

export function buildFoodItemFromDetected(
  detected: DetectedFoodItem,
  _index = 0,
): FoodItem {
  const { quantity, unitWeightG } = parsePortionHint(
    detected.name,
    detected.portion,
    detected.quantity,
  );
  const calPer100 = Number(detected.calories_per_100g) || 0;
  const caloriesPerUnit = Math.round((unitWeightG / 100) * calPer100);
  const totalCalories = Math.round(((unitWeightG * quantity) / 100) * calPer100);

  return {
    id: createUniqueFoodId('detected'),
    name: detected.name,
    image: getFoodImage(detected.name),
    quantity,
    calories: totalCalories,
    caloriesPerUnit,
    unit: detected.portion || `${unitWeightG}g`,
    protein_per_100g: Number(detected.protein_per_100g) || 0,
    carbs_per_100g: Number(detected.carbs_per_100g) || 0,
    fat_per_100g: Number(detected.fat_per_100g) || 0,
    calories_per_100g: calPer100,
    defaultWeight: unitWeightG,
    food_source: detected.source,
  };
}

// ─── lookupNutrition (fallback DB query) ──────────────────────────────────────

export async function lookupNutrition(names: string[]): Promise<FoodItem[]> {
  const results: FoodItem[] = [];

  for (const name of names) {
    try {
      const { data, error } = await supabase.rpc('resolve_food_nutrition', {
        p_name: name,
      });

      if (error) {
        console.error(`[nutritionLookup] RPC error for ${name}:`, error.message);
        continue;
      }

      if (data && data.length > 0) {
        const food = data[0];
        const defaultWeight = getPortionDefault(name);
        const calPer100 = Number(food.calories_per_100g) || 0;
        const caloriesPerUnit = Math.round((defaultWeight / 100) * calPer100);

        results.push({
          id: createUniqueFoodId('lookup'),
          name,
          image: getFoodImage(name),
          quantity: 1,
          calories: caloriesPerUnit,
          caloriesPerUnit,
          unit: `${defaultWeight}g`,
          protein_per_100g: Number(food.protein_per_100g) || 0,
          carbs_per_100g: Number(food.carbs_per_100g) || 0,
          fat_per_100g: Number(food.fat_per_100g) || 0,
          calories_per_100g: calPer100,
          defaultWeight,
          food_source: (food.source as FoodItem['food_source']) || 'custom',
        });
      }
    } catch (err) {
      console.error(`[nutritionLookup] Failed for ${name}:`, err);
    }
  }

  return results;
}
