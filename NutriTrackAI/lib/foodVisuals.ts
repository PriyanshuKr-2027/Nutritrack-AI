// lib/foodVisuals.ts
// Bundled local category badge metadata for food thumbnails (zero external network fetches).

export type FoodVisualCategory =
  | 'dal'
  | 'rice'
  | 'bread'
  | 'curry'
  | 'dairy'
  | 'drink'
  | 'snack'
  | 'sweet'
  | 'fruit_veg'
  | 'protein'
  | 'default';

export interface FoodVisualStyle {
  category: FoodVisualCategory;
  iconName:
    | 'bowl-mix'
    | 'rice'
    | 'bread-slice'
    | 'pot-steam'
    | 'cheese'
    | 'cup'
    | 'food-croissant'
    | 'cake-variant'
    | 'food-apple'
    | 'food-drumstick'
    | 'silverware-fork-knife';
  tint: string;
  bgColor: string;
  borderColor: string;
}

const VISUAL_STYLES: Record<FoodVisualCategory, FoodVisualStyle> = {
  dal: {
    category: 'dal',
    iconName: 'bowl-mix',
    tint: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.30)',
  },
  rice: {
    category: 'rice',
    iconName: 'rice',
    tint: '#e4e4e7',
    bgColor: 'rgba(228, 228, 231, 0.12)',
    borderColor: 'rgba(228, 228, 231, 0.25)',
  },
  bread: {
    category: 'bread',
    iconName: 'bread-slice',
    tint: '#fb923c',
    bgColor: 'rgba(251, 146, 60, 0.14)',
    borderColor: 'rgba(251, 146, 60, 0.30)',
  },
  curry: {
    category: 'curry',
    iconName: 'pot-steam',
    tint: '#22c55e',
    bgColor: 'rgba(34, 197, 94, 0.14)',
    borderColor: 'rgba(34, 197, 94, 0.30)',
  },
  dairy: {
    category: 'dairy',
    iconName: 'cheese',
    tint: '#38bdf8',
    bgColor: 'rgba(56, 189, 248, 0.14)',
    borderColor: 'rgba(56, 189, 248, 0.30)',
  },
  drink: {
    category: 'drink',
    iconName: 'cup',
    tint: '#2dd4bf',
    bgColor: 'rgba(45, 212, 191, 0.14)',
    borderColor: 'rgba(45, 212, 191, 0.30)',
  },
  snack: {
    category: 'snack',
    iconName: 'food-croissant',
    tint: '#facc15',
    bgColor: 'rgba(250, 204, 21, 0.14)',
    borderColor: 'rgba(250, 204, 21, 0.30)',
  },
  sweet: {
    category: 'sweet',
    iconName: 'cake-variant',
    tint: '#f472b6',
    bgColor: 'rgba(244, 114, 182, 0.14)',
    borderColor: 'rgba(244, 114, 182, 0.30)',
  },
  fruit_veg: {
    category: 'fruit_veg',
    iconName: 'food-apple',
    tint: '#4ade80',
    bgColor: 'rgba(74, 222, 128, 0.14)',
    borderColor: 'rgba(74, 222, 128, 0.30)',
  },
  protein: {
    category: 'protein',
    iconName: 'food-drumstick',
    tint: '#f87171',
    bgColor: 'rgba(248, 113, 113, 0.14)',
    borderColor: 'rgba(248, 113, 113, 0.30)',
  },
  default: {
    category: 'default',
    iconName: 'silverware-fork-knife',
    tint: '#22c55e',
    bgColor: 'rgba(34, 197, 94, 0.12)',
    borderColor: 'rgba(34, 197, 94, 0.25)',
  },
};

const CATEGORY_MATCHERS: Array<{ pattern: RegExp; category: FoodVisualCategory }> = [
  { pattern: /\b(?:dal|daal|rajma|chole|chana|kadhi|sambar|rasam|lentil|moong|masoor|toor|urad)\b/i, category: 'dal' },
  { pattern: /\b(?:biryani|pulao|khichdi|rice|chawal|poha|upma|pongal|idli|dosa|uttapam|appam)\b/i, category: 'rice' },
  { pattern: /\b(?:roti|chapati|phulka|paratha|naan|puri|poori|bhatura|bhature|bread|thepla|kulcha|pav)\b/i, category: 'bread' },
  { pattern: /\b(?:chai|tea|coffee|lassi|chaas|buttermilk|milk|juice|shake|smoothie|thandai|panna|sharbat|water)\b/i, category: 'drink' },
  { pattern: /\b(?:paneer|curd|dahi|raita|ghee|butter|cheese|yogurt|khoa|mawa|tofu)\b/i, category: 'dairy' },
  { pattern: /\b(?:samosa|pakoda|pakora|tikki|chaat|kachori|vada|dhokla|chips|namkeen|bhaji|cutlet|bhel)\b/i, category: 'snack' },
  { pattern: /\b(?:halwa|kheer|gulab jamun|jalebi|ladoo|laddu|barfi|payasam|cake|mithai|sweet|ice cream|kulfi)\b/i, category: 'sweet' },
  { pattern: /\b(?:chicken|egg|anda|omelette|bhurji|mutton|fish|meat|prawn|keema|tandoori)\b/i, category: 'protein' },
  { pattern: /\b(?:apple|banana|mango|papaya|guava|orange|salad|spinach|palak|gobhi|bhindi|aloo|matar|vegetable|sabzi)\b/i, category: 'fruit_veg' },
  { pattern: /\b(?:curry|masala|korma|kofta|bharta)\b/i, category: 'curry' },
];

export const CATEGORY_URI_PREFIX = 'category://';

export function getFoodCategory(name: string): FoodVisualCategory {
  const normalized = (name || '').trim();
  if (!normalized) return 'default';
  for (const { pattern, category } of CATEGORY_MATCHERS) {
    if (pattern.test(normalized)) return category;
  }
  return 'default';
}

export function getFoodVisualStyle(nameOrCategory: string): FoodVisualStyle {
  if (nameOrCategory?.startsWith(CATEGORY_URI_PREFIX)) {
    const key = nameOrCategory.slice(CATEGORY_URI_PREFIX.length) as FoodVisualCategory;
    if (key in VISUAL_STYLES) return VISUAL_STYLES[key];
  }
  return VISUAL_STYLES[getFoodCategory(nameOrCategory)];
}

export function getFoodCategoryUri(name: string): string {
  return `${CATEGORY_URI_PREFIX}${getFoodCategory(name)}`;
}
