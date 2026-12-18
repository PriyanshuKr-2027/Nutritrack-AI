import { describe, it, expect } from 'vitest';
import {
  getFoodCategory,
  getFoodCategoryUri,
  getFoodVisualStyle,
  CATEGORY_URI_PREFIX,
} from '../lib/foodVisuals';

describe('foodVisuals', () => {
  it('classifies Indian foods to bundled category URIs without remote URLs', () => {
    expect(getFoodCategory('Moong Dal Tadka')).toBe('dal');
    expect(getFoodCategory('Masala Dosa')).toBe('rice');
    expect(getFoodCategory('Butter Naan')).toBe('bread');
    expect(getFoodCategory('Thandai')).toBe('drink');
    expect(getFoodCategory('Samosa (Veg)')).toBe('snack');
    expect(getFoodCategory('Gulab Jamun')).toBe('sweet');
    expect(getFoodCategory('Palak Paneer')).toBe('dairy');

    const uri = getFoodCategoryUri('Rajma Chawal');
    expect(uri.startsWith(CATEGORY_URI_PREFIX)).toBe(true);
    expect(uri.includes('http')).toBe(false);

    const style = getFoodVisualStyle(uri);
    expect(style.iconName.length).toBeGreaterThan(0);
    expect(style.tint.startsWith('#')).toBe(true);
  });
});
