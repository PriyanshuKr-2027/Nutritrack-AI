import { consumedNutrients } from './nutrientTotals';
// lib/favorites.ts
// Helpers for 1-tap Favorites (user_favorites) and Copy Yesterday's Meal.

import { supabase } from './supabase';
import { getLocalDateString, getLocalDayRangeUtc, shiftLocalDate } from './dateUtils';
import { getFoodCategoryUri } from './foodVisuals';
import { createUniqueFoodId } from './nutritionLookup';
import type { FoodItem } from './nutritionLookup';

export interface FavoriteFoodRow {
  id: string;
  user_id: string;
  food_name: string;
  food_source: string;
  food_id: string | null;
  calories_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  serving_unit: string | null;
  serving_weight_g: number | null;
}

export interface YesterdayMealGroup {
  mealId: string;
  mealType: string;
  totalCalories: number;
  items: FoodItem[];
}

export async function fetchUserFavorites(userId: string): Promise<FavoriteFoodRow[]> {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('user_favorites')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as FavoriteFoodRow[];
}

export async function toggleUserFavorite(
  userId: string,
  food: {
    food_name: string;
    food_source?: string;
    food_id?: string | null;
    calories_per_100g: number;
    protein_per_100g: number;
    carbs_per_100g: number;
    fat_per_100g: number;
    fiber_per_100g?: number;
    serving_unit?: string | null;
    serving_weight_g?: number | null;
  },
  isCurrentlyFavorite: boolean,
): Promise<boolean> {
  if (!userId) return isCurrentlyFavorite;
  const cleanName = food.food_name.trim();
  if (!cleanName) return isCurrentlyFavorite;

  if (isCurrentlyFavorite) {
    const { error } = await supabase
      .from('user_favorites')
      .delete()
      .eq('user_id', userId)
      .ilike('food_name', cleanName);
    if (error) throw error;
    return false;
  }

  const weight =
    food.serving_weight_g && food.serving_weight_g > 0 ? food.serving_weight_g : 100;

  const { error } = await supabase.from('user_favorites').insert({
    user_id: userId,
    food_name: cleanName,
    food_source: food.food_source || 'ifct',
    food_id: food.food_id || null,
    calories_per_100g: Math.max(0, Number(food.calories_per_100g) || 0),
    protein_per_100g: Math.max(0, Number(food.protein_per_100g) || 0),
    carbs_per_100g: Math.max(0, Number(food.carbs_per_100g) || 0),
    fat_per_100g: Math.max(0, Number(food.fat_per_100g) || 0),
    fiber_per_100g: Math.max(0, Number(food.fiber_per_100g) || 0),
    serving_unit: food.serving_unit?.trim() || 'g',
    serving_weight_g: weight,
  });
  if (error) throw error;
  return true;
}

export async function fetchYesterdayMeals(userId: string, today = getLocalDateString()): Promise<YesterdayMealGroup[]> {
  if (!userId) return [];
  const yesterdayStr = shiftLocalDate(today, -1);
  const { startIso, endIso } = getLocalDayRangeUtc(yesterdayStr);

  const { data: meals, error } = await supabase
    .from('meals')
    .select(
      'id, meal_type, total_calories, meal_items(id, food_name, food_source, quantity, weight_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, label_nutrients(sugar_g, sodium_mg))',
    )
    .eq('user_id', userId)
    .gte('logged_at', startIso)
    .lte('logged_at', endIso)
    .order('logged_at', { ascending: false });

  if (error) throw error;
  if (!meals || meals.length === 0) return [];

  return meals
    .map((meal: any) => {
      const rawItems = Array.isArray(meal.meal_items) ? meal.meal_items : [];
      const items: FoodItem[] = rawItems.map((it: any) => {
        const qty = Math.max(0.5, Number(it.quantity) || 1);
        const totalWeight = Math.max(1, Number(it.weight_g) || 100);
        const nutrients = consumedNutrients(it);
        const unitWeight = Math.round((totalWeight / qty) * 10) / 10;
        const factor = 100 / totalWeight;
        const cal100 = Math.round(Number(it.calories || 0) * factor * 10) / 10;
        const p100 = Math.round(Number(it.protein_g || 0) * factor * 10) / 10;
        const c100 = Math.round(Number(it.carbs_g || 0) * factor * 10) / 10;
        const f100 = Math.round(Number(it.fat_g || 0) * factor * 10) / 10;
        const fib100 = Math.round(Number(it.fiber_g || 0) * factor * 10) / 10;
        const calUnit = Math.round((unitWeight / 100) * cal100);

        return {
          id: createUniqueFoodId('yest'),
          name: it.food_name,
          image: getFoodCategoryUri(it.food_name),
          quantity: qty,
          calories: Math.round(Number(it.calories || calUnit * qty)),
          caloriesPerUnit: calUnit,
          unit: `${unitWeight}g`,
          servingUnit: 'g',
          protein_per_100g: p100,
          carbs_per_100g: c100,
          fat_per_100g: f100,
          fiber_per_100g: fib100,
          calories_per_100g: cal100,
          sugar_per_100g: nutrients.sugar * 100 / totalWeight,
          sodium_mg_per_100g: nutrients.sodium * 100 / totalWeight,
          defaultWeight: unitWeight,
          food_source: (it.food_source as FoodItem['food_source']) || 'ifct',
        };
      });

      const totalCalories =
        Number(meal.total_calories || 0) || items.reduce((s, i) => s + i.calories, 0);

      return {
        mealId: meal.id,
        mealType: meal.meal_type || 'snack',
        totalCalories: Math.round(totalCalories),
        items,
      };
    })
    .filter((m) => m.items.length > 0);
}
