// lib/barcodeScanner.ts
// OpenFoodFacts v2 barcode lookup with kJ/salt fallbacks, User-Agent, and timeout.

import type { LabelData } from './types';

export interface ProductData extends LabelData {
  productName: string;
}

const OFF_TIMEOUT_MS = 8000;
const USER_AGENT = 'NutriTrackAI/1.0 (https://github.com/nutritrack-ai)';

export function isValidBarcode(barcode: string): boolean {
  return /^\d{6,14}$/.test((barcode || '').trim());
}

export async function lookupBarcode(barcode: string): Promise<ProductData | null> {
  const clean = (barcode || '').trim();
  if (!isValidBarcode(clean)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
      clean,
    )}.json?fields=product_name,product_name_en,brands,serving_size,nutrition_data_per,nutriments`;
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const data = await response.json();
    if (data.status !== 1 || !data.product) return null;

    const p = data.product;
    const n = p.nutriments || {};

    // Accept a single gram amount or a household measure with a gram equivalent.
    // A volume, count or multipack alone does not establish a serving mass.
    const serving = String(p.serving_size ?? '').trim().replace(',', '.');
    const portion = serving.match(/^(?:\d+(?:\.\d+)?\s+)?[a-z ]+\s*\(([^()]+)\)$/i);
    const match = (portion?.[1] ?? serving).trim().match(/^(\d+(?:\.\d+)?)\s*(?:g|grams?|gm|gms)$/i);
    const grams = Number(match?.[1]);
    const mass = Number.isFinite(grams) && grams > 0 ? grams : 100;
    const scale = mass / 100;
    const perServing = (key: string): number | undefined => {
      if (n[key + '_100g'] != null) return Number(n[key + '_100g']) * scale;
      if (n[key + '_serving'] != null && grams > 0) return Number(n[key + '_serving']);
      if (n[key] == null || (p.nutrition_data_per === 'serving' && !(grams > 0))) return undefined;
      return Number(n[key]) * (p.nutrition_data_per === 'serving' ? 1 : scale);
    };
    const display = (value = 0) =>
      String(Number.isFinite(value) ? Math.max(0, Number(value.toFixed(6))) : 0);
    const kcal = perServing('energy-kcal') ?? (perServing('energy-kj') ?? perServing('energy') ?? 0) / 4.184;
    const sodium = perServing('sodium');
    return {
      productName: (p.product_name || p.product_name_en || p.brands || '').trim() || 'Unknown Product',
      servingSize: `${mass}g`,
      calories: display(kcal),
      protein: display(perServing('proteins')),
      carbs: display(perServing('carbohydrates')),
      fat: display(perServing('fat')),
      sodium: display(sodium == null ? (perServing('salt') ?? 0) * 400 : sodium * 1000),
      sugar: display(perServing('sugars')),
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      console.warn('[barcodeScanner] Request timed out for barcode:', clean);
    } else {
      console.error('[barcodeScanner] Error fetching barcode:', err);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}
