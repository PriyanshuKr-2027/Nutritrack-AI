// lib/foodDetect.ts
// Photo + Voice detection via Supabase Edge Function `food-detect`.

import { Image } from 'react-native';
import { preparePlate, jpeg } from './plateImage';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';

import { supabase } from './supabase';
import {
  DetectedFoodItem,
  buildFoodItemFromDetected,
  FoodItem,
} from './nutritionLookup';

export type { DetectedFoodItem } from './nutritionLookup';

export interface PhotoDetectResult {
  tier: 'api';
  missing?: DetectedFoodItem[];
  unresolved?: string[];
  provider: string;
  foods: DetectedFoodItem[];
  meal_type: string;
}

export interface PhotoDetectManual {
  tier: 'manual';
  reason:
    | 'daily_limit_reached'
    | 'no_foods_detected'
    | 'rate_limited'
    | 'timeout'
    | string;
}

export type PhotoDetectResponse = PhotoDetectResult | PhotoDetectManual;

// ─── Validation ───────────────────────────────────────────────────────────────

const MIN_FILE_SIZE = 50 * 1024;        // 50 KB
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const MIN_AUDIO_SIZE = 1024;            // 1 KB
const MAX_AUDIO_SIZE = 5 * 1024 * 1024; // 5 MB
const MIN_DIMENSION = 300;

interface ValidationResult {
  valid: boolean;
  reason?: string;
  portrait?: boolean;
}

function getImageDimensions(uri: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      () => resolve(null),
    );
  });
}

async function validateImage(uri: string): Promise<ValidationResult> {
  if (!uri) return { valid: false, reason: 'Missing image URI' };
  try {
    const info = (await FileSystem.getInfoAsync(uri)) as any;
    if (!info.exists) return { valid: false, reason: 'File does not exist' };

    const size = info.size ?? 0;
    if (size < MIN_FILE_SIZE) {
      return {
        valid: false,
        reason: `Image too small (${Math.round(size / 1024)} KB). Minimum 50 KB.`,
      };
    }
    if (size > MAX_FILE_SIZE) {
      return {
        valid: false,
        reason: `Image too large (${Math.round(size / (1024 * 1024))} MB). Maximum 10 MB.`,
      };
    }

    const dims = await getImageDimensions(uri);
    if (dims && (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION)) {
      return {
        valid: false,
        reason: `Image resolution too low (${dims.width}x${dims.height}). Minimum ${MIN_DIMENSION}px.`,
      };
    }

    return { valid: true, portrait: !!dims && dims.height > dims.width };
  } catch {
    return { valid: false, reason: 'Cannot read image file.' };
  }
}

async function invokeFoodDetect<T>(
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  if (signal && supabaseUrl && supabaseAnonKey) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error('Not authenticated');

    const resp = await fetch(`${supabaseUrl}/functions/v1/food-detect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      console.warn('[detect]', body.mode, resp.status, errBody.code);
      if (body.mode === 'photo' && resp.status === 401) return { tier: 'manual', reason: 'Sign in again to scan food.' } as T;
      if (body.mode === 'photo' && resp.status === 429) return { tier: 'manual', reason: 'rate_limited' } as T;
      if (errBody.code === 'user_daily_limit_reached' && body.mode === 'photo') {
        return { tier: 'manual', reason: 'daily_limit_reached' } as T;
      }
      if (resp.status === 504 && body.mode === 'photo') {
        return { tier: 'manual', reason: 'timeout' } as T;
      }
      throw new Error(errBody?.error || `Edge Function HTTP ${resp.status}`);
    }
    return (await resp.json()) as T;
  }

  const { data, error } = await supabase.functions.invoke('food-detect', {
    body,
  });
  if (error) throw error;
  return data as T;
}

// ─── detectFoodFromPhoto ──────────────────────────────────────────────────────

export async function detectFoodFromPhoto(
  imageUri: string,
  signal?: AbortSignal,
): Promise<PhotoDetectResponse> {
  const validation = await validateImage(imageUri);
  if (!validation.valid) {
    return { tier: 'manual', reason: validation.reason ?? 'invalid_image' };
  }

  const started = Date.now();
  const resize = (size: number) => validation.portrait ? { height: size } : { width: size };
  let stage = 'resize';
  try {
    const full = await ImageManipulator.manipulateAsync(imageUri, [{ resize: resize(1024) }],
      { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG, base64: true });
    if (!full.base64) return { tier: 'manual', reason: 'base64_conversion_failed' };
    if (signal?.aborted) return { tier: 'manual', reason: 'timeout' };

    // Only decode a small copy in JS for the optional board.
    let compartmentImage: string | undefined;
    try {
      const small = await ImageManipulator.manipulateAsync(full.uri, [{ resize: resize(512) }],
        { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (small.base64 && !signal?.aborted) {
        const { board } = preparePlate(small.base64);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!signal?.aborted) compartmentImage = jpeg(board);
      }
    } catch {
      console.warn('[photo] compartment processing skipped');
    }
    if (signal?.aborted) return { tier: 'manual', reason: 'timeout' };
    stage = 'request';
    console.info('[photo] prepared', Date.now() - started, !!compartmentImage);
    const response = await invokeFoodDetect<PhotoDetectResponse>(
      { mode: 'photo', imageBase64: full.base64, compartmentImage, supportsReview: true },
      signal,
    );
    console.info('[photo]', response.tier === 'manual' ? response.reason : response.provider, Date.now() - started);
    if ('attempts' in response) console.info('[vision attempts]', JSON.stringify(response.attempts));
    return response;
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      return { tier: 'manual', reason: 'timeout' };
    }
    console.warn('[photo]', stage, err?.name, Date.now() - started);
    if (stage === 'resize') return { tier: 'manual', reason: 'Could not prepare the image. Try another photo.' };
    if (/network|fetch/i.test(err?.message)) return { tier: 'manual', reason: 'Check your connection and retry.' };
    if (err?.message === 'Not authenticated') return { tier: 'manual', reason: 'Sign in again to scan food.' };
    return { tier: 'manual', reason: 'edge_function_error' };
  }
}

// ─── Voice detection ──────────────────────────────────────────────────────────

export interface VoiceDetectResult {
  transcript: string;
  items: FoodItem[];
  meal_type: string;
}

export async function detectFoodFromVoice(
  audioUri: string,
  mimeType = 'audio/m4a',
  signal?: AbortSignal,
): Promise<VoiceDetectResult> {
  if (!audioUri) {
    throw new Error('No audio recording URI found. Please try again.');
  }

  const info = (await FileSystem.getInfoAsync(audioUri)) as any;
  if (!info.exists) {
    throw new Error('Recorded audio file was not found.');
  }
  const size = info.size ?? 0;
  if (size < MIN_AUDIO_SIZE) {
    throw new Error('Recording was too short. Please speak clearly and try again.');
  }
  if (size > MAX_AUDIO_SIZE) {
    throw new Error('Recording exceeds the 5 MB limit.');
  }

  let audioBase64: string;
  try {
    audioBase64 = await FileSystem.readAsStringAsync(audioUri, {
      encoding: 'base64' as any,
    });
  } catch {
    throw new Error('Failed to read audio file as base64');
  }

  const data = await invokeFoodDetect<{
    transcript?: string;
    items?: DetectedFoodItem[];
    meal_type?: string;
  }>({ mode: 'voice', audioBase64, mimeType }, signal);

  const { transcript = '', items: rawItems = [], meal_type = 'snack' } = data || {};
  const items: FoodItem[] = rawItems.map((item, i) =>
    buildFoodItemFromDetected(item, i),
  );

  return { transcript, items, meal_type };
}
