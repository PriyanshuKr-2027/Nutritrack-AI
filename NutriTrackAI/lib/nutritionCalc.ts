// ─────────────────────────────────────────────────────────────────────────────
// lib/nutritionCalc.ts
//
// Pure nutrition calculation functions — no UI, no side effects, no imports.
//
// Formula sources:
//   BMR  — Mifflin-St Jeor (1990)
//   TDEE — Standard activity multipliers (Ainsworth et al.)
//   Deficit cap — 1,000 kcal/day (~1 kg/week)
//   Surplus cap — 500 kcal/day (~0.45 kg/week)
//   Calorie floor — 1,500 kcal (male) / 1,200 kcal (female/other)
//   Protein — 2 g/kg reference weight (BMI-25 capped), ceiling 35% of goal kcal
// ─────────────────────────────────────────────────────────────────────────────

export type Gender        = "male" | "female" | "other";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "active";
export type Goal          = "lose" | "maintain" | "gain";

// ── Input ────────────────────────────────────────────────────────────────────

export interface UserStats {
  weight:        number;        // kg (convert imperial before calling)
  height:        number;        // cm (convert imperial before calling)
  age:           number;
  gender:        Gender;
  activityLevel: ActivityLevel;
  goal:          Goal;
  targetWeight?: number;        // kg — required when goal !== "maintain"
  weeks?:        number;        // target duration — required when goal !== "maintain"
}

// ── Output ───────────────────────────────────────────────────────────────────

export interface NutritionPlan {
  goalCalories:  number;        // kcal/day
  protein:       number;        // g/day
  carbs:         number;        // g/day
  fat:           number;        // g/day

  bmr:           number;
  tdee:          number;

  dailyDelta:          number;  // kcal (negative = deficit, positive = surplus)
  weeklyWeightChange:  number;  // kg/week (negative = loss)
  estimatedWeeks:      number;  // may differ from input.weeks if capped/floored

  warningCapped:           boolean; // deficit/surplus hit safety ceiling
  warningExtendedTimeline: boolean; // timeline extended due to cap or floor
  warningAggressiveGain:   boolean; // surplus > 500 kcal
  warningFloorHit:         boolean; // clamped to minimum daily calorie floor
  warningDirectionMismatch: boolean; // targetWeight conflicts with goal direction

  goal:          Goal;
  targetWeight?: number;
  inputWeeks?:   number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const KCAL_PER_KG = 7700;
const MAX_DAILY_DEFICIT = 1000;
const MAX_DAILY_SURPLUS = 500;
const MIN_CALORIES_MALE = 1500;
const MIN_CALORIES_DEFAULT = 1200;
const MAX_PROTEIN_KCAL_SHARE = 0.35;
const FAT_KCAL_SHARE = 0.25;

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light:     1.375,
  moderate:  1.55,
  active:    1.725,
};

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 — BMR (Mifflin-St Jeor)
// ─────────────────────────────────────────────────────────────────────────────

export function calculateBMR(
  weight: number,
  height: number,
  age:    number,
  gender: Gender,
): number {
  if (
    !Number.isFinite(weight) || weight <= 0 ||
    !Number.isFinite(height) || height <= 0 ||
    !Number.isFinite(age) || age <= 0
  ) {
    return 0;
  }
  const base = 10 * weight + 6.25 * height - 5 * age;
  if (gender === "male")   return Math.max(0, Math.round(base + 5));
  if (gender === "female") return Math.max(0, Math.round(base - 161));
  return Math.max(0, Math.round(base - 78));
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 2 — TDEE
// ─────────────────────────────────────────────────────────────────────────────

export function calculateTDEE(bmr: number, activityLevel: ActivityLevel): number {
  if (!Number.isFinite(bmr) || bmr <= 0) return 0;
  const multiplier = ACTIVITY_MULTIPLIERS[activityLevel] ?? ACTIVITY_MULTIPLIERS.sedentary;
  return Math.round(bmr * multiplier);
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 3 — Goal-adjusted calories (direction-checked & floor-guarded)
// ─────────────────────────────────────────────────────────────────────────────

export interface GoalCaloriesResult {
  goalCalories:             number;
  dailyDelta:               number;
  weeklyWeightChange:       number;
  estimatedWeeks:           number;
  warningCapped:            boolean;
  warningExtendedTimeline:  boolean;
  warningAggressiveGain:    boolean;
  warningFloorHit:          boolean;
  warningDirectionMismatch: boolean;
}

export function calculateGoalCalories(
  tdee:          number,
  goal:          Goal,
  currentWeight: number,
  targetWeight?: number,
  weeks?:        number,
  gender:        Gender = "female",
): GoalCaloriesResult {
  const safeTdee = Number.isFinite(tdee) && tdee > 0 ? Math.round(tdee) : 0;

  const baseResult: GoalCaloriesResult = {
    goalCalories:             safeTdee,
    dailyDelta:               0,
    weeklyWeightChange:       0,
    estimatedWeeks:           0,
    warningCapped:            false,
    warningExtendedTimeline:  false,
    warningAggressiveGain:    false,
    warningFloorHit:          false,
    warningDirectionMismatch: false,
  };

  if (
    safeTdee === 0 ||
    goal === "maintain" ||
    !Number.isFinite(currentWeight) || currentWeight <= 0 ||
    targetWeight === undefined || !Number.isFinite(targetWeight) || targetWeight <= 0 ||
    weeks === undefined || !Number.isFinite(weeks)
  ) {
    return baseResult;
  }

  const safeWeeks = Math.max(1, Math.round(weeks));

  // Reject wrong-direction or zero-change goals instead of stripping sign via Math.abs.
  if (goal === "lose" && targetWeight >= currentWeight) {
    return { ...baseResult, warningDirectionMismatch: targetWeight > currentWeight };
  }
  if (goal === "gain" && targetWeight <= currentWeight) {
    return { ...baseResult, warningDirectionMismatch: targetWeight < currentWeight };
  }

  const weightDiff    = Math.abs(targetWeight - currentWeight);
  const totalKcal     = weightDiff * KCAL_PER_KG;
  const rawDailyDelta = totalKcal / (safeWeeks * 7);

  let warningCapped           = false;
  let warningExtendedTimeline = false;
  let warningAggressiveGain   = false;
  let warningFloorHit         = false;
  let cappedDelta             = rawDailyDelta;

  if (goal === "lose") {
    if (rawDailyDelta > MAX_DAILY_DEFICIT) {
      cappedDelta             = MAX_DAILY_DEFICIT;
      warningCapped           = true;
      warningExtendedTimeline = true;
    }

    const clinicalFloor = gender === "male" ? MIN_CALORIES_MALE : MIN_CALORIES_DEFAULT;
    const minAllowed    = Math.min(safeTdee, clinicalFloor);
    let goalCalories    = Math.round(safeTdee - cappedDelta);

    if (goalCalories < minAllowed) {
      goalCalories            = minAllowed;
      warningFloorHit         = true;
      warningExtendedTimeline = true;
    }

    const actualDeficit = Math.max(0, safeTdee - goalCalories);
    const estimatedWeeks =
      actualDeficit > 0 && (warningCapped || warningFloorHit)
        ? Math.ceil(totalKcal / (actualDeficit * 7))
        : actualDeficit > 0
        ? safeWeeks
        : 0;

    return {
      goalCalories,
      dailyDelta:              -actualDeficit,
      weeklyWeightChange:      Math.round(-((actualDeficit * 7) / KCAL_PER_KG) * 100) / 100,
      estimatedWeeks,
      warningCapped,
      warningExtendedTimeline,
      warningAggressiveGain:   false,
      warningFloorHit,
      warningDirectionMismatch: false,
    };
  }

  // goal === "gain"
  if (rawDailyDelta > MAX_DAILY_SURPLUS) {
    cappedDelta           = MAX_DAILY_SURPLUS;
    warningCapped         = true;
    warningAggressiveGain = true;
    warningExtendedTimeline = true;
  }

  const roundedSurplus = Math.round(cappedDelta);
  const goalCalories   = safeTdee + roundedSurplus;
  const estimatedWeeks = warningCapped && roundedSurplus > 0
    ? Math.ceil(totalKcal / (roundedSurplus * 7))
    : safeWeeks;

  return {
    goalCalories,
    dailyDelta:              roundedSurplus,
    weeklyWeightChange:      Math.round(((roundedSurplus * 7) / KCAL_PER_KG) * 100) / 100,
    estimatedWeeks,
    warningCapped,
    warningExtendedTimeline,
    warningAggressiveGain,
    warningFloorHit:         false,
    warningDirectionMismatch: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 4 — Macros (reference-weight protein & calorie-share cap)
// ─────────────────────────────────────────────────────────────────────────────

export interface MacroResult {
  protein: number; // g
  fat:     number; // g
  carbs:   number; // g
}

export function calculateMacros(
  goalCalories: number,
  bodyWeightKg: number,
  heightCm?:    number,
): MacroResult {
  if (!Number.isFinite(goalCalories) || goalCalories <= 0) {
    return { protein: 0, fat: 0, carbs: 0 };
  }

  const safeWeight = Number.isFinite(bodyWeightKg) && bodyWeightKg > 0 ? bodyWeightKg : 0;
  let refWeight = safeWeight;
  if (Number.isFinite(heightCm) && (heightCm ?? 0) > 0) {
    const heightM = (heightCm as number) / 100;
    const bmi25Weight = 25 * heightM * heightM;
    refWeight = Math.min(safeWeight, bmi25Weight);
  }

  const maxProteinG = (goalCalories * MAX_PROTEIN_KCAL_SHARE) / 4;
  const protein     = Math.max(0, Math.round(Math.min(2 * refWeight, maxProteinG)));
  const proteinKcal = protein * 4;

  const fatKcal = Math.round(goalCalories * FAT_KCAL_SHARE);
  const fat     = Math.max(0, Math.round(fatKcal / 9));

  const remainingKcal = Math.max(0, goalCalories - proteinKcal - fat * 9);
  const carbs         = Math.max(0, Math.round(remainingKcal / 4));

  return { protein, fat, carbs };
}

// ─────────────────────────────────────────────────────────────────────────────
// Unit conversions
// ─────────────────────────────────────────────────────────────────────────────

/** lbs → kg */
export function lbsToKg(lbs: number): number {
  if (!Number.isFinite(lbs) || lbs <= 0) return 0;
  return Math.round(lbs * 0.453592 * 10) / 10;
}

/** Explicit feet + inches → cm (e.g. 5, 11 → 180 cm). */
export function feetInchesToCm(feet: number, inches: number): number {
  if (!Number.isFinite(feet) || feet < 0 || !Number.isFinite(inches) || inches < 0) {
    return 0;
  }
  const totalInches = Math.floor(feet) * 12 + Math.min(11, Math.max(0, inches));
  return Math.round(totalInches * 2.54);
}

/**
 * @deprecated Ambiguous for 5'10"/5'11" when passed as a JS number.
 * Prefer `feetInchesToCm(feet, inches)`.
 */
export function ftToCm(ft: number): number {
  if (!Number.isFinite(ft) || ft <= 0) return 0;
  const feet = Math.floor(ft);
  const inches = Math.round((ft - feet) * 10);
  return feetInchesToCm(feet, inches);
}

// ─────────────────────────────────────────────────────────────────────────────
// Master function
// ─────────────────────────────────────────────────────────────────────────────

export function calculatePlan(stats: UserStats): NutritionPlan {
  const bmr  = calculateBMR(stats.weight, stats.height, stats.age, stats.gender);
  const tdee = calculateTDEE(bmr, stats.activityLevel);

  const goalResult = calculateGoalCalories(
    tdee,
    stats.goal,
    stats.weight,
    stats.targetWeight,
    stats.weeks,
    stats.gender,
  );

  const macros = calculateMacros(goalResult.goalCalories, stats.weight, stats.height);

  return {
    bmr,
    tdee,
    goalCalories:             goalResult.goalCalories,
    protein:                  macros.protein,
    carbs:                    macros.carbs,
    fat:                      macros.fat,
    dailyDelta:               goalResult.dailyDelta,
    weeklyWeightChange:       goalResult.weeklyWeightChange,
    estimatedWeeks:           goalResult.estimatedWeeks,
    warningCapped:            goalResult.warningCapped,
    warningExtendedTimeline:  goalResult.warningExtendedTimeline,
    warningAggressiveGain:    goalResult.warningAggressiveGain,
    warningFloorHit:          goalResult.warningFloorHit,
    warningDirectionMismatch: goalResult.warningDirectionMismatch,
    goal:                     stats.goal,
    targetWeight:             stats.targetWeight,
    inputWeeks:               stats.weeks,
  };
}
