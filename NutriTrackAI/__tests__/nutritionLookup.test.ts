import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
  },
}));

import {
  getPortionDefault,
  buildFoodItemFromDetected,
} from '../lib/nutritionLookup';

describe('nutritionLookup', () => {
  it('resolves Indian portions on word boundaries without substring collisions', () => {
    expect(getPortionDefault('Gulab Jamun')).toBe(60);
    expect(getPortionDefault('Daliya')).toBe(100);
    expect(getPortionDefault('Mandalay Chicken')).toBe(100);
    expect(getPortionDefault('Licorice Candy')).toBe(100);
    expect(getPortionDefault('Rice Bran Oil')).toBe(15);
    expect(getPortionDefault('Chole Bhature')).toBe(250);
    expect(getPortionDefault('Pakode')).toBe(50);
  });

  it('uses explicit gram portion weights from detection prompts', () => {
    const item = buildFoodItemFromDetected({
      name: 'Roti',
      portion: '2 rotis (90g)',
      calories_per_100g: 300,
      protein_per_100g: 9,
      carbs_per_100g: 50,
      fat_per_100g: 6,
      fiber_per_100g: 3.5,
      source: 'ifct',
      confidence: 0.95,
    });
    expect(item.quantity).toBe(2);
    expect(item.defaultWeight).toBe(45);
    expect(item.calories).toBe(270);
    expect(item.fiber_per_100g).toBe(3.5);
  });

  it('prefers verified DB serving_weight_g and serving_unit when no gram hint is given', () => {
    const item = buildFoodItemFromDetected({
      name: 'Thandai',
      portion: '',
      quantity: 1,
      calories_per_100g: 100,
      protein_per_100g: 3.6,
      carbs_per_100g: 9.1,
      fat_per_100g: 5.9,
      fiber_per_100g: 0.8,
      serving_unit: 'glass',
      serving_weight_g: 253.5,
      source: 'ifct',
      confidence: 0.99,
    });
    expect(item.defaultWeight).toBe(253.5);
    expect(item.servingUnit).toBe('glass');
    expect(item.calories).toBe(254);
    expect(item.image.startsWith('category://')).toBe(true);
  });
});
