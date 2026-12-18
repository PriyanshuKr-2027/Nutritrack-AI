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
    )}.json?fields=product_name,product_name_en,brands,serving_size,nutriments`;
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const data = await response.json();
    if (data.status !== 1 || !data.product) return null;

    const p = data.product;
    const n = p.nutriments || {};

    const rawKcal =
      n['energy-kcal_100g'] != null
        ? Number(n['energy-kcal_100g'])
        : n['energy-kcal'] != null
        ? Number(n['energy-kcal'])
        : n['energy-kj_100g'] != null
        ? Number(n['energy-kj_100g']) / 4.184
        : n['energy-kj'] != null
        ? Number(n['energy-kj']) / 4.184
        : 0;

    const sodiumMg =
      n['sodium_100g'] != null
        ? Number(n['sodium_100g']) * 1000
        : n['sodium'] != null
        ? Number(n['sodium']) * 1000
        : n['salt_100g'] != null
        ? Number(n['salt_100g']) * 400
        : n['salt'] != null
        ? Number(n['salt']) * 400
        : 0;

    const name =
      (p.product_name || p.product_name_en || p.brands || '').trim() ||
      'Unknown Product';

    return {
      productName: name,
      servingSize: (p.serving_size || '100g').trim(),
      calories: String(Math.max(0, Math.round(Number.isFinite(rawKcal) ? rawKcal : 0))),
      protein: String(Math.max(0, Number(n['proteins_100g'] ?? n['proteins'] ?? 0) || 0)),
      carbs: String(Math.max(0, Number(n['carbohydrates_100g'] ?? n['carbohydrates'] ?? 0) || 0)),
      fat: String(Math.max(0, Number(n['fat_100g'] ?? n['fat'] ?? 0) || 0)),
      sodium: String(Math.max(0, Math.round(Number.isFinite(sodiumMg) ? sodiumMg : 0))),
      sugar: String(Math.max(0, Number(n['sugars_100g'] ?? n['sugars'] ?? 0) || 0)),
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
