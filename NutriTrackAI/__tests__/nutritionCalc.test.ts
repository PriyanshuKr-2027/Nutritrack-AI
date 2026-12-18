import { describe, it, expect } from 'vitest';
import {
  feetInchesToCm,
  calculateGoalCalories,
  calculatePlan,
  calculateMacros,
} from '../lib/nutritionCalc';

describe('nutritionCalc', () => {
  it('converts feet and inches accurately', () => {
    expect(feetInchesToCm(5, 10)).toBe(178);
    expect(feetInchesToCm(5, 11)).toBe(180);
    expect(feetInchesToCm(-5, 5)).toBe(0);
  });

  it('guards weeks <= 0 and negative weeks safely', () => {
    const sameZero = calculateGoalCalories(2400, 'lose', 80, 80, 0, 'male');
    expect(Number.isFinite(sameZero.goalCalories)).toBe(true);
    expect(sameZero.dailyDelta).toBe(0);

    const negWeeks = calculateGoalCalories(2200, 'lose', 70, 65, -2, 'female');
    expect(negWeeks.goalCalories).toBeLessThanOrEqual(2200);
    expect(negWeeks.dailyDelta).toBeLessThan(0);
  });

  it('detects wrong-direction goals without inverting delta', () => {
    const wrongLose = calculateGoalCalories(2200, 'lose', 70, 90, 10, 'male');
    expect(wrongLose.warningDirectionMismatch).toBe(true);
    expect(wrongLose.dailyDelta).toBe(0);
    expect(wrongLose.goalCalories).toBe(2200);

    const wrongGain = calculateGoalCalories(2200, 'gain', 80, 60, 10, 'male');
    expect(wrongGain.warningDirectionMismatch).toBe(true);
    expect(wrongGain.dailyDelta).toBe(0);
  });

  it('enforces clinical calorie floor cleanly', () => {
    const femalePlan = calculatePlan({
      weight: 50,
      height: 155,
      age: 30,
      gender: 'female',
      activityLevel: 'sedentary',
      goal: 'lose',
      targetWeight: 45,
      weeks: 4,
    });
    expect(femalePlan.warningFloorHit).toBe(true);
    expect(femalePlan.goalCalories).toBe(1200);
  });

  it('avoids 0g carbs and calorie overshoot at high bodyweight', () => {
    const m = calculateMacros(1400, 150, 175);
    expect(m.carbs).toBeGreaterThan(0);
    const totalKcal = m.protein * 4 + m.fat * 9 + m.carbs * 4;
    expect(Math.abs(totalKcal - 1400)).toBeLessThanOrEqual(15);
  });
});
