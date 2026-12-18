// lib/ocrParser.ts
// Table-aware nutrition label parser supporting US FDA and Indian FSSAI formats.

import type { LabelData, OcrLineBox } from './types';

function normalizeNumber(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^<\s*/, '')
    .replace(/,/g, '.');
  if (/^(nil|none|trace|traces)$/i.test(cleaned)) return '0';
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return '';
  return String(num);
}

function getBoxBounds(box: OcrLineBox): { cy: number; x: number; h: number } | null {
  const f = box.frame;
  if (!f) return null;
  const top = typeof f.top === 'number' ? f.top : typeof f.y === 'number' ? f.y : null;
  const left = typeof f.left === 'number' ? f.left : typeof f.x === 'number' ? f.x : 0;
  const height = typeof f.height === 'number' ? f.height : 20;
  if (top == null) return null;
  return { cy: top + height / 2, x: left, h: Math.max(height, 10) };
}

/** Cluster OCR lines sharing similar vertical coordinates into single horizontal rows. */
export function reconstructRowsFromBoxes(boxes: OcrLineBox[]): string {
  const withCoords = boxes
    .map((b) => ({ text: (b.text || '').trim(), bounds: getBoxBounds(b) }))
    .filter((b) => b.text.length > 0);

  if (withCoords.length === 0) return '';
  if (withCoords.some((b) => b.bounds === null)) {
    return withCoords.map((b) => b.text).join('\n');
  }

  const sorted = (withCoords as Array<{ text: string; bounds: { cy: number; x: number; h: number } }>).sort(
    (a, b) => a.bounds.cy - b.bounds.cy,
  );

  const rows: Array<{ cy: number; h: number; items: typeof sorted }> = [];
  for (const item of sorted) {
    const row = rows.find((r) => Math.abs(r.cy - item.bounds.cy) <= Math.max(r.h, item.bounds.h) * 0.6);
    if (row) {
      row.items.push(item);
      row.cy = (row.cy * (row.items.length - 1) + item.bounds.cy) / row.items.length;
    } else {
      rows.push({ cy: item.bounds.cy, h: item.bounds.h, items: [item] });
    }
  }

  return rows
    .map((r) =>
      r.items
        .sort((a, b) => a.bounds.x - b.bounds.x)
        .map((i) => i.text)
        .join(' '),
    )
    .join('\n');
}

const VALUE_TOKEN = '(<\\s*\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?)';

const LABEL_KEYS: Array<{ field: keyof LabelData; pattern: RegExp }> = [
  { field: 'calories', pattern: /^(?:energy(?:\s*value)?|calories?|cal)(?:\s*\([^)]*\))?$/i },
  { field: 'protein', pattern: /^proteins?(?:\s*\([^)]*\))?$/i },
  { field: 'carbs', pattern: /^(?:total\s+)?(?:carbohydrates?|carbs?)(?:\s*\([^)]*\))?$/i },
  { field: 'sugar', pattern: /^(?:total\s+)?sugars?(?:\s*\([^)]*\))?$/i },
  { field: 'fat', pattern: /^(?:total\s+)?fat(?:\s*\([^)]*\))?$/i },
  { field: 'sodium', pattern: /^sodium(?:\s*\([^)]*\))?$/i },
];

function isNumericOnlyLine(line: string): boolean {
  return /^(?:<\s*)?\d+(?:[.,]\d+)?\s*(?:kcal|kj|g|mg|%)?$/i.test(line.trim());
}

/** Handles ML Kit column-first OCR where all labels appear before all values. */
function parseColumnarFallback(lines: string[]): Partial<LabelData> {
  const result: Partial<LabelData> = {};
  const labelIndices: Array<{ idx: number; field: keyof LabelData; isSalt?: boolean }> = [];

  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i].trim();
    if (/^(saturated|trans|mono|poly|added)\b/i.test(clean)) continue;
    for (const { field, pattern } of LABEL_KEYS) {
      if (pattern.test(clean)) {
        labelIndices.push({ idx: i, field });
        break;
      }
    }
  }

  if (labelIndices.length < 2) return result;

  const firstValIdx = lines.findIndex((line, i) => i > labelIndices[labelIndices.length - 1].idx && isNumericOnlyLine(line));
  if (firstValIdx === -1) return result;

  const values: string[] = [];
  for (let i = firstValIdx; i < lines.length && values.length < labelIndices.length; i++) {
    if (isNumericOnlyLine(lines[i])) values.push(lines[i].trim());
  }

  if (values.length !== labelIndices.length) return result;

  labelIndices.forEach((entry, idx) => {
    const raw = values[idx];
    const m = raw.match(new RegExp(VALUE_TOKEN, 'i'));
    if (!m) return;
    let num = normalizeNumber(m[1]);
    if (entry.field === 'calories' && /kj/i.test(raw) && !/kcal/i.test(raw) && num) {
      num = String(Math.round(parseFloat(num) / 4.184));
    }
    if (num) (result as any)[entry.field] = num;
  });

  return result;
}

export function parseNutritionLabel(
  rawText: string,
  boxes?: OcrLineBox[],
): Partial<LabelData> {
  const sourceText = boxes && boxes.length > 0 ? reconstructRowsFromBoxes(boxes) : rawText || '';
  const lines = sourceText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matchFirst = (regexes: RegExp[]): string => {
    for (const regex of regexes) {
      const m = sourceText.match(regex);
      if (m && m[1]) {
        const normalized = normalizeNumber(m[1]);
        if (normalized !== '') return normalized;
      }
    }
    return '';
  };

  // ── Serving size (inline or next line) ────────────────────────────────────
  let servingSize = '';
  const inlineServing = sourceText.match(/serving\s+size[\s:]+([^\n]+)/i);
  if (inlineServing && inlineServing[1].trim()) {
    servingSize = inlineServing[1].trim();
  } else {
    const idx = lines.findIndex((l) => /^serving\s+size:?$/i.test(l));
    if (idx !== -1 && lines[idx + 1]) {
      servingSize = lines[idx + 1].trim();
    }
  }

  // ── Calories (prefer kcal over kJ when both are present; anchor words & horizontal whitespace) ──
  let calories = matchFirst([
    new RegExp(`\\b(?:energy(?:\\s+value)?|calories?|cal)\\b[^\\n\\d<]*?${VALUE_TOKEN}[ \\t]*kcal`, 'i'),
    new RegExp(`\\b(?:energy(?:\\s+value)?|calories?|cal)\\b[^\\n]*?\\/[ \\t]*${VALUE_TOKEN}(?:[ \\t]*kcal)?`, 'i'),
    new RegExp(`\\b(?:energy(?:\\s+value)?|calories?|cal)[ \\t]*\\([ \\t]*kcal[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\b(?:calories?|cal)[ \\t:]+${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\benergy(?:\\s+value)?[ \\t:]+${VALUE_TOKEN}(?![ \\t]*kj)`, 'i'),
  ]);

  if (!calories) {
    const kj = matchFirst([
      new RegExp(`\\benergy(?:\\s+value)?[ \\t]*\\([ \\t]*kj[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
      new RegExp(`\\benergy(?:\\s+value)?\\b[^\\n\\d<]*?${VALUE_TOKEN}[ \\t]*kj`, 'i'),
    ]);
    if (kj) {
      calories = String(Math.round(parseFloat(kj) / 4.184));
    }
  }

  // ── Protein ───────────────────────────────────────────────────────────────
  const protein = matchFirst([
    new RegExp(`\\bproteins?[ \\t]*\\([ \\t]*g[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\bproteins?[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
  ]);

  // ── Carbohydrates ─────────────────────────────────────────────────────────
  const carbs = matchFirst([
    new RegExp(`\\b(?:total[ \\t]+)?(?:carbohydrates?|carbs?)[ \\t]*\\([ \\t]*g[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\b(?:total[ \\t]+)?(?:carbohydrates?|carbs?)[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
  ]);

  // ── Total Fat (never shadow with Saturated / Trans / Mono / Poly) ────────
  let fat = matchFirst([
    new RegExp(`\\btotal[ \\t]+fat[ \\t]*\\([ \\t]*g[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\btotal[ \\t]+fat[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
  ]);
  if (!fat) {
    for (const line of lines) {
      if (/\b(?:saturated|trans|mono|poly)\b/i.test(line)) continue;
      const m = line.match(
        new RegExp(`(?:^|\\s)fat(?:[ \\t]*\\([ \\t]*g[ \\t]*\\))?[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
      );
      if (m && m[1]) {
        fat = normalizeNumber(m[1]);
        if (fat !== '') break;
      }
    }
  }

  // ── Total Sugars (never shadow with Added Sugars) ────────────────────────
  let sugar = matchFirst([
    new RegExp(`\\btotal[ \\t]+sugars?[ \\t]*\\([ \\t]*g[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\btotal[ \\t]+sugars?[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
  ]);
  if (!sugar) {
    for (const line of lines) {
      if (/\badded\b/i.test(line)) continue;
      const m = line.match(
        new RegExp(`(?:^|\\s)sugars?(?:[ \\t]*\\([ \\t]*g[ \\t]*\\))?[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*g)?`, 'i'),
      );
      if (m && m[1]) {
        sugar = normalizeNumber(m[1]);
        if (sugar !== '') break;
      }
    }
  }

  // ── Sodium (fallback: salt g × 400 -> mg) ─────────────────────────────────
  let sodium = matchFirst([
    new RegExp(`\\bsodium[ \\t]*\\([ \\t]*mg[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
    new RegExp(`\\bsodium[ \\t:]+${VALUE_TOKEN}(?:[ \\t]*mg)?`, 'i'),
  ]);
  if (!sodium) {
    const saltG = matchFirst([
      new RegExp(`\\bsalt[ \\t]*\\([ \\t]*g[ \\t]*\\)[ \\t:]*${VALUE_TOKEN}`, 'i'),
      new RegExp(`\\bsalt[ \\t:]+${VALUE_TOKEN}[ \\t]*g`, 'i'),
    ]);
    if (saltG) {
      sodium = String(Math.round(parseFloat(saltG) * 400));
    }
  }

  const parsed: Partial<LabelData> = {
    servingSize,
    calories,
    protein,
    carbs,
    fat,
    sodium,
    sugar,
    rawOcrText: rawText,
  };

  // If the primary pass found almost nothing, try matching columnar blocks.
  const populated = ['calories', 'protein', 'carbs', 'fat', 'sodium', 'sugar'].filter(
    (k) => Boolean((parsed as any)[k]),
  ).length;
  if (populated < 2) {
    const columnar = parseColumnarFallback(lines);
    return {
      servingSize: parsed.servingSize || columnar.servingSize || '',
      calories: parsed.calories || columnar.calories || '',
      protein: parsed.protein || columnar.protein || '',
      carbs: parsed.carbs || columnar.carbs || '',
      fat: parsed.fat || columnar.fat || '',
      sodium: parsed.sodium || columnar.sodium || '',
      sugar: parsed.sugar || columnar.sugar || '',
      rawOcrText: rawText,
    };
  }

  return parsed;
}
