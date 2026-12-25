import { consumedNutrients } from './nutrientTotals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { getFoodImage } from './nutritionLookup';
import type { FoodItem } from './nutritionLookup';

export interface CachedMealPattern {
  fingerprint: string;
  mealType: string;
  frequency: number;
  typicalMinutes: number[]; // minutes since local midnight (0..1439)
  items: FoodItem[];
}

const VALID_FOOD_SOURCES = new Set<FoodItem['food_source']>([
  'ifct',
  'usda',
  'ai_generated',
  'openfoodfacts',
  'custom',
]);
const TIME_WINDOW_MINUTES = 90;
const MIN_JACCARD_OVERLAP = 0.5;

function getCacheKey(userId: string): string {
  return `meal_patterns:${userId}`;
}

function normalizeFoodName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeJaccardOverlap(aNames: string[], bNames: string[]): number {
  const aSet = new Set(aNames.map(normalizeFoodName).filter(Boolean));
  const bSet = new Set(bNames.map(normalizeFoodName).filter(Boolean));
  if (aSet.size === 0 || bSet.size === 0) return 0;

  let intersection = 0;
  for (const name of aSet) {
    if (bSet.has(name)) intersection += 1;
  }
  const union = aSet.size + bSet.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function isWithinCircularMinutes(a: number, b: number, windowMin = TIME_WINDOW_MINUTES): boolean {
  const diff = Math.abs(a - b) % 1440;
  const circular = Math.min(diff, 1440 - diff);
  return circular <= windowMin;
}

export async function clearMealCache(userId?: string): Promise<void> {
  try {
    if (userId) {
      await AsyncStorage.removeItem(getCacheKey(userId));
    } else {
      const keys = await AsyncStorage.getAllKeys();
      const mealKeys = keys.filter((k) => k === 'meal_patterns' || k.startsWith('meal_patterns:'));
      if (mealKeys.length > 0) await AsyncStorage.multiRemove(mealKeys);
    }
  } catch (err) {
    console.warn('[mealCache] Error clearing cache:', err);
  }
}

export async function syncMealPatterns(userId: string): Promise<void> {
  if (!userId) return;

  try {
    const { data: meals, error } = await supabase
      .from('meals')
      .select(`
        id,
        meal_type,
        logged_at,
        meal_items ( id, food_name, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, label_nutrients(sugar_g, sodium_mg), weight_g, quantity, food_source )
      `)
      .eq('user_id', userId)
      .order('logged_at', { ascending: false })
      .limit(30);

    if (error) throw error;

    // Clear stale cache cleanly when the user has zero logged meals.
    if (!meals || meals.length === 0) {
      await AsyncStorage.setItem(getCacheKey(userId), JSON.stringify([]));
      return;
    }

    const patternMap = new Map<string, CachedMealPattern>();

    for (const meal of meals) {
      if (!meal.meal_items || !Array.isArray(meal.meal_items) || meal.meal_items.length === 0) {
        continue;
      }

      const itemsArr = meal.meal_items as any[];
      const sortedNames = itemsArr
        .map((i) => normalizeFoodName(i.food_name))
        .filter(Boolean)
        .sort();
      if (sortedNames.length === 0) continue;

      const fingerprint = sortedNames.join('|');
      const d = new Date(meal.logged_at);
      const minutes = d.getHours() * 60 + d.getMinutes();

      if (patternMap.has(fingerprint)) {
        const existing = patternMap.get(fingerprint)!;
        existing.frequency += 1;
        existing.typicalMinutes.push(minutes);
      } else {
        const items: FoodItem[] = itemsArr.map((i) => {
          const qty = typeof i.quantity === 'number' && i.quantity > 0 ? i.quantity : 1;
          const totalWeight = typeof i.weight_g === 'number' && i.weight_g > 0 ? i.weight_g : 100;
          const nutrients = consumedNutrients(i);
          const unitWeight = totalWeight / qty;

          const calPer100 = i.calories ? (i.calories / totalWeight) * 100 : 0;
          const pPer100 = i.protein_g ? (i.protein_g / totalWeight) * 100 : 0;
          const cPer100 = i.carbs_g ? (i.carbs_g / totalWeight) * 100 : 0;
          const fPer100 = i.fat_g ? (i.fat_g / totalWeight) * 100 : 0;
          const fibPer100 = i.fiber_g ? (i.fiber_g / totalWeight) * 100 : 0;

          const safeSource = VALID_FOOD_SOURCES.has(i.food_source)
            ? (i.food_source as FoodItem['food_source'])
            : 'custom';

          const caloriesPerUnit = Math.round((unitWeight / 100) * calPer100);
          const totalCalories = Math.round(((unitWeight * qty) / 100) * calPer100);

          return {
            id: String(i.id),
            name: i.food_name,
            image: getFoodImage(i.food_name),
            quantity: qty,
            calories: totalCalories,
            caloriesPerUnit,
            unit: `${Math.round(unitWeight)}g`,
            servingUnit: 'g',
            calories_per_100g: calPer100,
            protein_per_100g: pPer100,
            carbs_per_100g: cPer100,
            fat_per_100g: fPer100,
            fiber_per_100g: fibPer100,
            sugar_per_100g: nutrients.sugar * 100 / totalWeight,
            sodium_mg_per_100g: nutrients.sodium * 100 / totalWeight,
            defaultWeight: unitWeight,
            food_source: safeSource,
          };
        });

        patternMap.set(fingerprint, {
          fingerprint,
          mealType: meal.meal_type || 'snack',
          frequency: 1,
          typicalMinutes: [minutes],
          items,
        });
      }
    }

    const frequentPatterns = Array.from(patternMap.values()).filter((p) => p.frequency >= 3);
    await AsyncStorage.setItem(getCacheKey(userId), JSON.stringify(frequentPatterns));
  } catch (err) {
    console.warn('[mealCache] Error syncing patterns:', err);
  }
}

/**
 * Return the most frequent cached pattern matching BOTH:
 *  - exact circular +/- 90 minute window of current local time
 *  - Jaccard item-name overlap >= 0.5 against detectedItems
 */
export async function checkMealCache(
  userId: string,
  detectedItems: FoodItem[] = [],
): Promise<CachedMealPattern | null> {
  if (!userId || detectedItems.length === 0) return null;

  try {
    const raw = await AsyncStorage.getItem(getCacheKey(userId));
    if (!raw) return null;

    const patterns: CachedMealPattern[] = JSON.parse(raw);
    if (!Array.isArray(patterns) || patterns.length === 0) return null;

    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const detectedNames = detectedItems.map((i) => i.name);

    let bestMatch: CachedMealPattern | null = null;
    let bestScore = 0;

    for (const p of patterns) {
      if (!Array.isArray(p.typicalMinutes)) continue;
      const inWindow = p.typicalMinutes.some((m) =>
        isWithinCircularMinutes(m, currentMinutes),
      );
      if (!inWindow) continue;

      const overlap = computeJaccardOverlap(
        detectedNames,
        p.items.map((i) => i.name),
      );
      if (overlap < MIN_JACCARD_OVERLAP) continue;

      const score = overlap * 100 + p.frequency;
      if (score > bestScore) {
        bestScore = score;
        bestMatch = p;
      }
    }

    return bestMatch;
  } catch (err) {
    console.warn('[mealCache] Error checking cache:', err);
    return null;
  }
}
