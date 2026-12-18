import { describe, it, expect } from 'vitest';
import {
  getLocalDayRangeUtc,
  shiftLocalDate,
  isValidLocalDateString,
  getLocalDateString,
  computeStreakMetrics,
} from '../lib/dateUtils';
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
