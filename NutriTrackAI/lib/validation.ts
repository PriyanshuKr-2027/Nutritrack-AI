// lib/validation.ts
// Lightweight pure-TS validation helpers for onboarding, profile editing, and custom foods.

import type { Goal } from './nutritionCalc';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateAge(raw: string | number): ValidationResult {
  const age = Number(raw);
  if (!Number.isFinite(age) || !Number.isInteger(age)) {
    return { valid: false, error: 'Enter a whole number for age.' };
  }
  if (age < 13 || age > 100) {
    return { valid: false, error: 'Age must be between 13 and 100.' };
  }
  return { valid: true };
}

export function validateHeightCm(cm: number): ValidationResult {
  if (!Number.isFinite(cm) || cm < 100 || cm > 250) {
    return { valid: false, error: 'Height must be between 100 and 250 cm.' };
  }
  return { valid: true };
}

export function validateWeightKg(kg: number, label = 'Weight'): ValidationResult {
  if (!Number.isFinite(kg) || kg < 25 || kg > 300) {
    return { valid: false, error: `${label} must be between 25 and 300 kg.` };
  }
  return { valid: true };
}

export function validateGoalInput(
  goal: Goal,
  currentWeightKg: number,
  targetWeightKg?: number,
  weeks?: number,
): ValidationResult {
  if (goal === 'maintain') return { valid: true };

  if (targetWeightKg === undefined || !Number.isFinite(targetWeightKg)) {
    return { valid: false, error: 'Enter a valid target weight.' };
  }
  const twCheck = validateWeightKg(targetWeightKg, 'Target weight');
  if (!twCheck.valid) return twCheck;

  if (goal === 'lose' && targetWeightKg >= currentWeightKg) {
    return {
      valid: false,
      error: 'Target weight must be lower than your current weight to lose weight.',
    };
  }
  if (goal === 'gain' && targetWeightKg <= currentWeightKg) {
    return {
      valid: false,
      error: 'Target weight must be higher than your current weight to gain weight.',
    };
  }

  if (weeks === undefined || !Number.isFinite(weeks) || weeks < 1 || weeks > 104) {
    return { valid: false, error: 'Timeline must be between 1 and 104 weeks.' };
  }

  return { valid: true };
}

export function validateMacroValue(raw: string, label: string, required = false): ValidationResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return required ? { valid: false, error: `${label} is required.` } : { valid: true };
  }
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val < 0) {
    return { valid: false, error: `${label} must be 0 or greater.` };
  }
  return { valid: true };
}
