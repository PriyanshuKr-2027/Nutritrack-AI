import { describe, it, expect } from 'vitest';
import { parseNutritionLabel } from '../lib/ocrParser';

describe('ocrParser', () => {
  it('parses FSSAI tabular parenthetical header labels', () => {
    const text = `NUTRITION INFORMATION
Per 100g
Energy (kcal) 492
Protein (g) 6.5
Carbohydrate (g) 68.2
Total Sugars (g) 14.0
Total Fat (g) 21.4
Sodium (mg) 340`;

    const r = parseNutritionLabel(text);
    expect(r.calories).toBe('492');
    expect(r.protein).toBe('6.5');
    expect(r.carbs).toBe('68.2');
    expect(r.sugar).toBe('14');
    expect(r.fat).toBe('21.4');
    expect(r.sodium).toBe('340');
  });

  it('parses multiline stacked column blocks', () => {
    const text = `Energy
Protein
Carbohydrate
Total Fat
Sodium
Sugars
350 kcal
12g
55g
8.5g
420mg
4g`;

    const r = parseNutritionLabel(text);
    expect(r.calories).toBe('350');
    expect(r.protein).toBe('12');
    expect(r.carbs).toBe('55');
    expect(r.fat).toBe('8.5');
    expect(r.sodium).toBe('420');
    expect(r.sugar).toBe('4');
  });

  it('handles bounding-box horizontal row pairing', () => {
    const boxes = [
      { text: 'Protein (g)', frame: { top: 100, left: 10, height: 20 } },
      { text: '9.5', frame: { top: 102, left: 200, height: 20 } },
      { text: 'Energy (kcal)', frame: { top: 60, left: 10, height: 20 } },
      { text: '410', frame: { top: 58, left: 200, height: 20 } },
    ];
    const r = parseNutritionLabel('', boxes);
    expect(r.calories).toBe('410');
    expect(r.protein).toBe('9.5');
  });

  it('handles kJ/kcal pairs, comma decimals, <0.5, salt->sodium, and Added vs Total sugars', () => {
    const r1 = parseNutritionLabel(
      'Energy Value: 2050 kJ / 490 kcal\nProtein: 8,2 g\nCarbohydrates: <0.5 g\nSalt: 1.2 g',
    );
    expect(r1.calories).toBe('490');
    expect(r1.protein).toBe('8.2');
    expect(r1.carbs).toBe('0.5');
    expect(r1.sodium).toBe('480');

    const r2 = parseNutritionLabel(
      'Added Sugars 14g\nTotal Sugars 18g\nSaturated Fat 5g\nTotal Fat 12g',
    );
    expect(r2.sugar).toBe('18');
    expect(r2.fat).toBe('12');
  });
});

it('uses serving quantities and skips RDA percentages', () => {
  const p = parseNutritionLabel('Per 100g  Per Serve (20 g)  % RDA\nEnergy (kcal) 498 99.6 5%\nProtein (g) 8.8 1.8 4%\nTotal Fat (g) 23.2 4.6 7%\nCarbohydrate (g) 63.5 12.7');
  expect(p).toMatchObject({servingSize:'20 g', calories:'99.6', protein:'1.8', fat:'4.6', carbs:'12.7',per100Calories:'498'});
});
it('recovers split headers and decimal loss but flags unreadable fat', () => {
  const p = parseNutritionLabel('Total Fat (9)\nSaturated Fat (g)\nT(Per\n100 g)\nEnergy Value (kcal)\nProtein (a)\nCarbohydrate (g)63.5\nTotal Sugars (a)\nAdded Sugars (g)\nTrans Fat (g)\nCholesterol (mg)\nSodium (mg)\n498\n88\n6.0\nNETOt\n1.8\n(Per Per Serve\n23.2\nServe, % Cortriosion\n20 g)|to RDA\n996\n1.8\n12.7\n1.2\n04\n46');
  expect(p).toMatchObject({servingSize:'20 g', calories:'99.6', protein:'1.8', carbs:'12.7', reviewLabel:true, fat:''});
});
it('scales single basis rows only once', () => {
  expect(parseNutritionLabel('Serving size 25 g\nPer 100 g\nCalories 400\nProtein 20g\nFat 8g')).toMatchObject({calories:'100',protein:'5',fat:'2'});
});
