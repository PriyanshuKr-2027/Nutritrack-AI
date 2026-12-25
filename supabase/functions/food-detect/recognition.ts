type Dish = { name: string; quantity: number; uncertain?: boolean };
type Choice = { detected: string; chosen: string };
export const key = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{M}0-9]+/gu, " ")
    .trim();

// Each row is a single dish, not a set of nutritionally interchangeable dishes.
const names = [
  ["White Rice (Cooked)", "rice", "chawal", "white rice", "steamed rice", "plain rice", "चावल"],
  ["Vegetable Pulao", "veg pulao", "veg pulav", "vegetable pulav", "pulav", "पुलाव"],
  ["Veg Biryani", "vegetable biryani", "veg biriyani"],
  [
    "Sabzi (mixed vegetable)",
    "mixed vegetable",
    "mixed vegetables",
    "mix veg",
    "mixed sabzi",
    "mixed veg",
    "mixed vegetable curry",
    "vegetable sabzi",
  ],
  ["Chole Masala", "chana masala", "chole", "chhole", "channa masala", "chickpea curry"],
  ["Aloo Gobhi", "aloo gobi", "potato cauliflower"],
  ["Aloo Matar", "aloo matar curry"],
  ["Chapati/Roti", "roti", "chapati", "chapatti", "phulka", "रोटी"],
  ["Tandoori roti"],
  ["Puri", "poori", "poodi", "पुरी", "पूरी"],
  ["Naan", "naan bread"],
  ["Paratha (Plain)", "paratha"],
  ["Curd (Dahi, Full Fat)", "curd", "dahi", "दही"],
  ["Raita", "plain raita"],
  ["Gulab Jamun", "gulab jamoon", "gulabjamun"],
  ["Jalebi"],
  ["Samosa"],
  ["Paneer Butter Masala"],
  ["Matar Paneer", "mutter paneer", "mattar paneer"],
  ["Dal (yellow lentils)", "dal", "daal", "yellow dal"],
  ["Dal tadka", "tadka dal"],
  ["Rajma Masala", "rajma curry"],
  ["Plain Dosa", "dosa"],
  ["Upma"],
  ["Poha"],
  ["Idli"],
  ["Dal Chawal", "dal rice", "dal with rice"],
  ["Rajma Chawal", "rajma rice"],
  ["Chole Chawal", "chole rice"],
  ["Pulao"],
  ["Bhatura", "bhature"],
];
const aliases = new Map(
  names.flatMap(([dish, ...other]) => [dish, ...other].map((n) => [key(n), dish] as const)),
);

// Only accept a unique single-character typo, never a substring match.
export function closeName(a: string, b: string) {
  a = key(a);
  b = key(b);
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 7 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}
export function canonical(name: string) {
  const exact = aliases.get(key(name));
  if (exact) return exact;
  const matches = new Set([...aliases].filter(([a]) => closeName(name, a)).map(([, n]) => n));
  return matches.size === 1 ? [...matches][0] : name;
}

const groups = [
  ["White Rice (Cooked)", "Vegetable Pulao", "Veg Biryani", "Pulao"],
  ["Sabzi (mixed vegetable)", "Aloo Gobhi", "Aloo Matar", "Matar Paneer", "Chole Masala"],
  ["Matar Paneer", "Paneer Butter Masala", "Aloo Matar"],
  ["Chole Masala", "Rajma Masala", "Dal tadka", "Dal (yellow lentils)"],
  ["Chapati/Roti", "Naan", "Tandoori roti", "Paratha (Plain)"],
  ["Puri", "Bhatura", "Paratha (Plain)"],
  ["Curd (Dahi, Full Fat)", "Raita"],
  ["Upma", "Poha", "Idli"],
  ["Gulab Jamun", "Jalebi"],
];
export function uncertain(d: Dish) {
  return (
    !!d.uncertain ||
    /^(?:vegetable curry|curry|sabzi|vegetables?|rice dish|bread|dessert|sweet|sauce|gravy|dal|rice|white rice \(cooked\))$/i.test(
      d.name,
    )
  );
}
export function alternatives(name: string, history: Choice[]) {
  const target = canonical(name);
  const counts = new Map<string, number>();
  for (const h of history) {
    const chosen = canonical(h.chosen);
    const score = canonical(h.detected) === target ? 10 : 1;
    counts.set(chosen, (counts.get(chosen) ?? 0) + score);
  }
  const personal = history
    .filter((h) => canonical(h.detected) === target)
    .map((h) => canonical(h.chosen));
  const nearby = groups.filter((group) => group.includes(target)).flat();
  return [...new Set([...personal, ...nearby])]
    .filter((n) => n !== target)
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
    .slice(0, 4);
}

export const rice = "White Rice (Cooked)";
export const recipes: Record<string, string> = {
  "Dal Chawal": "Dal (yellow lentils)",
  "Rajma Chawal": "Rajma Masala",
  "Chole Chawal": "Chole Masala",
};
// Example standard plate, 150g cooked rice and 150g cooked curry, 300g yield.
export function recipe(name: string, catalog: Map<string, any>) {
  const curry = catalog.get(recipes[name]),
    base = catalog.get(rice);
  if (!base || !curry) return;
  const values: Record<string, number> = {};
  for (const field of ["calories", "protein", "carbs", "fat", "fiber"]) {
    const k = field + "_per_100g";
    values[k] = (Number(base[k] ?? 0) * 150 + Number(curry[k] ?? 0) * 150) / 300;
  }
  return {
    name,
    ...values,
    serving_unit: "plate",
    serving_weight_g: 300,
    source: "ai_generated",
    estimate: "Recipe estimate",
  };
}

export const prompt =
  "Identify Indian foods on this plate. Inspect every compartment and partially hidden food. Only output one short line per visible dish: specific local dish name | quantity. Count pieces individually, use 1 per bowl or serving. No weights or commentary. If no food, output NONE.";

export async function enrichScan(
  db: any,
  userId: string,
  dishes: Dish[],
  extra: Dish[],
  provider: string,
  signal: AbortSignal,
  fallback: (dish: Dish) => Promise<any>,
  secondProvider?: string,
) {
  const { data: history = [] } = await db
    .from("photo_feedback")
    .select("detected,chosen")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  const options = (d: Dish) => alternatives(d.name, history ?? []);
  const requested = [
    ...new Set([
      ...dishes.map((d) => canonical(d.name)),
      rice,
      "Vegetable Pulao",
      "Sabzi (mixed vegetable)",
      ...Object.values(recipes),
      ...extra.map((d) => canonical(d.name)),
      ...dishes.flatMap(options),
    ]),
  ];
  const fields =
    "name,calories_per_100g,protein_per_100g,carbs_per_100g,fat_per_100g,fiber_per_100g,serving_unit,serving_weight_g";
  const safe = requested.filter((n) => !/[",\\]/.test(n)).slice(0, 64);
  const [base, reviewed] = await Promise.all([
    db.from("ifct_foods").select(fields).in("name", safe),
    db.from("food_candidates").select("name,nutrition").eq("status", "approved").in("name", safe),
  ]);
  const catalog = new Map<string, any>();
  for (const row of reviewed.data ?? []) {
    const nutrients = ["calories", "protein", "carbs", "fat", "fiber"].map(
      (field) => field + "_per_100g",
    );
    const n = row.nutrition;
    if (
      !nutrients.every(
        (k) => Number.isFinite(n[k]) && n[k] >= 0 && n[k] <= (k === "calories_per_100g" ? 1000 : 100),
      )
    )
      continue;
    const kcal = 4 * (n.protein_per_100g + n.carbs_per_100g) + 9 * n.fat_per_100g;
    if (Math.abs(kcal - n.calories_per_100g) > Math.max(30, kcal * 0.3)) continue;
    catalog.set(row.name, {
      ...Object.fromEntries(nutrients.map((k) => [k, n[k]])),
      name: row.name,
      source: "ai_generated",
      estimate: "Reviewed estimate",
    });
  }
  for (const row of base.data ?? []) catalog.set(row.name, { ...row, source: "ifct" });
  const asItem = (name: string, qty: number) => {
    const r = catalog.get(name);
    if (!r) return;
    const weight = Number(r.serving_weight_g);
    const hasUnit = weight > 0 && r.serving_unit && r.serving_unit !== "g";
    return {
      ...r,
      quantity: qty,
      serving_weight_g: hasUnit ? weight : null,
      portion: hasUnit
        ? qty + " " + r.serving_unit + " (" + Math.round(weight * qty) + "g)"
        : qty + " serving",
      confidence: 0.8,
    };
  };
  const opinion = new Set(extra.map(d => canonical(d.name)));
  let lookupCount = 0;
  const results = await Promise.all(
    dishes.map(async (d) => {
      const name = canonical(d.name);
      const suggestions = options(d)
        .map((n) => asItem(n, d.quantity))
        .filter(Boolean);
      let item = asItem(name, d.quantity);
      if (!item) {
        const calculated = recipe(name, catalog);
        if (calculated) {
          catalog.set(name, calculated);
          item = asItem(name, d.quantity);
        }
      }
      if (!item) {
        if (++lookupCount > 3) return null;
        try {
          item = await fallback({ ...d, name });
        } catch {
          signal.throwIfAborted();
        }
      }
      if (!item) return null;
      return {
        ...item,
        detected: name,
        provider,
        uncertain: uncertain(d) || (opinion.size > 0 && !opinion.has(name)),
        suggestions,
        estimate: item.estimate ?? (item.source === "ai_generated" ? "AI estimate" : undefined),
      };
    }),
  );
  const foods = results.filter(Boolean);
  const seen = new Set(dishes.map((d) => canonical(d.name)));
  const additions = [...extra];
  if (dishes.length >= 4)
    additions.push(
      { name: rice, quantity: 1 },
      { name: "Vegetable Pulao", quantity: 1 },
      { name: "Sabzi (mixed vegetable)", quantity: 1 },
    );
  const missing = additions
    .filter((d) => !seen.has(canonical(d.name)))
    .map((d) => {
      const name = canonical(d.name),
        item = asItem(name, d.quantity);
      return item ? { ...item, provider: opinion.has(name) ? secondProvider : "quick-add", detected: name, uncertain: true } : null;
    })
    .filter(Boolean)
    .filter((x, i, list) => list.findIndex((y) => y.name === x.name) === i)
    .slice(0, 5);
  return { foods, missing, unresolved: dishes.filter((_, i) => !results[i]).map((d) => d.name) };
}
