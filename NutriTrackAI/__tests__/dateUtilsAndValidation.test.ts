import { describe, it, expect } from 'vitest';
import {
  getLocalDayRangeUtc,
  shiftLocalDate,
  isValidLocalDateString,
  getLocalDateString,
  computeStreakMetrics,
  computeDayStreaks,
  localDay,
  localMealType,
  localMealLabel,
} from '../lib/dateUtils';
import { queryKeys } from '../lib/queryKeys';
import { isValidBarcode } from '../lib/barcodeScanner';
import {
  validateAge,
  validateHeightCm,
  validateGoalInput,
} from '../lib/validation';

describe('dateUtils & validation', () => {
  it('computes full local UTC bounds and validates dates', () => {
    const range = getLocalDayRangeUtc('2026-12-16');
    expect(Date.parse(range.endIso) - Date.parse(range.startIso)).toBe(86399999);
    expect(shiftLocalDate('2026-03-01', -1)).toBe('2026-02-28');
    expect(isValidLocalDateString('2026-02-30')).toBe(false);
    expect(isValidLocalDateString('2026-12-16')).toBe(true);
  });

  it('computes current and longest streaks accurately', () => {
    const today = getLocalDateString();
    const yday = shiftLocalDate(today, -1);
    const twoDaysAgo = shiftLocalDate(today, -2);
    const streak = computeStreakMetrics([
      new Date(`${today}T12:00:00`).toISOString(),
      new Date(`${yday}T12:00:00`).toISOString(),
      new Date(`${twoDaysAgo}T12:00:00`).toISOString(),
    ]);
    expect(streak.currentStreak).toBe(3);
    expect(streak.longestStreak).toBe(3);
    expect(streak.totalDaysLogged).toBe(3);
  });

  it('keeps all-time streaks across month and year boundaries', () => {
    const today = '2027-01-04';
    const days = new Set(Array.from({ length: 365 }, (_, i) => shiftLocalDate(today, -i)));
    expect(computeDayStreaks(days, today)).toMatchObject({
      currentStreak: 365, longestStreak: 365, totalDaysLogged: 365, daysThisWeek: 1,
    });
    days.delete(shiftLocalDate(today, -45));
    expect(computeDayStreaks(days, today).currentStreak).toBe(45);
    expect(computeDayStreaks(days, shiftLocalDate(today, 1)).currentStreak).toBe(45);
    expect(computeDayStreaks(days, shiftLocalDate(today, 2)).currentStreak).toBe(0);
  });

  it('separates relative date queries at local midnight and after travel', () => {
    const before = localDay(new Date(2026, 11, 31, 23, 59, 59));
    const after = localDay(new Date(2027, 0, 1));
    const keys = (day: typeof before) => [
      queryKeys.dashboard('user', day), queryKeys.yesterdayMeals('user', day),
      queryKeys.profileStats('user', day), queryKeys.trends('user', 7, day),
    ];
    const moved = { ...before, timeZone: before.timeZone === 'UTC' ? 'Asia/Kolkata' : 'UTC' };
    keys(before).forEach((key, index) => {
      expect(key).not.toEqual(keys(after)[index]);
      expect(key).not.toEqual(keys(moved)[index]);
    });
  });

  it('validates barcodes and user health bounds', () => {
    expect(isValidBarcode('8901058000290')).toBe(true);
    expect(isValidBarcode('abc123')).toBe(false);
    expect(validateAge('12').valid).toBe(false);
    expect(validateAge('25').valid).toBe(true);
    expect(validateHeightCm(175).valid).toBe(true);
    expect(validateHeightCm(50).valid).toBe(false);
    expect(validateGoalInput('lose', 70, 80, 10).valid).toBe(false);
    expect(validateGoalInput('lose', 70, 65, 10).valid).toBe(true);
  });
});

describe('local meal suggestions', () => {
  it('uses the device clock at every boundary including midnight', () => {
    for (const [hour, expected] of [
      [0,'snack'], [4,'snack'], [5,'breakfast'], [10,'breakfast'], [11,'lunch'],
      [15,'lunch'], [16,'snack'], [18,'snack'], [19,'dinner'], [22,'dinner'], [23,'snack'],
    ] as const) {
      for (const minute of [0, 59]) {
        const now = new Date(2026, 11, 25, hour, minute);
        expect(localMealType(now)).toBe(expected);
        expect(localMealLabel(now)).toBe(expected[0].toUpperCase() + expected.slice(1));
      }
    }
  });
});
