export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type FoodSource =
  | 'ifct'
  | 'usda'
  | 'ai_generated'
  | 'openfoodfacts'
  | 'custom'
  | 'ocr_label'
  | 'label';

export interface LabelData {
  productName?: string;
  mealType?: MealType;
  servingSize: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  sodium: string;
  sugar: string;
  rawOcrText?: string;
  per100Calories?: string;
  reviewLabel?: boolean;
}

export interface OcrLineBox {
  text: string;
  frame?: {
    top?: number;
    left?: number;
    width?: number;
    height?: number;
    x?: number;
    y?: number;
  };
}
