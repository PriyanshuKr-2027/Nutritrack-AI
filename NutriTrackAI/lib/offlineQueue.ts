// lib/offlineQueue.ts
// User-scoped persistent mutation queue for logging meals offline and syncing on reconnect.

import AsyncStorage from '@react-native-async-storage/async-storage';

export interface QueuedMealItem {
  food_name: string;
  food_source: string;
  quantity: number;
  weight_g: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g?: number | null;
  sodium_mg?: number | null;
}

export interface QueuedLabelPayload {
  energy_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  sodium_mg: number;
  sugar_g: number;
  serving_size: string | null;
  raw_ocr_text: string | null;
}

export interface QueuedMealEntry {
  clientMutationId: string;
  userId: string;
  mealType: string;
  loggedAt: string;
  dayStart: string;
  dayEnd: string;
  detectionSource: 'manual' | 'photo' | 'voice' | 'label';
  items: QueuedMealItem[];
  label: QueuedLabelPayload | null;
  queuedAt: string;
  retryCount: number;
}

const QUEUE_KEY_PREFIX = 'pending_meals_queue:';

export function getOfflineQueueKey(userId: string): string {
  return `${QUEUE_KEY_PREFIX}${userId}`;
}

export function isLikelyNetworkError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('network error') ||
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('internet') ||
    msg.includes('offline')
  );
}

export async function getQueuedMeals(userId: string): Promise<QueuedMealEntry[]> {
  if (!userId) return [];
  try {
    const raw = await AsyncStorage.getItem(getOfflineQueueKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function enqueueOfflineMeal(
  entry: Omit<QueuedMealEntry, 'queuedAt' | 'retryCount'>,
): Promise<QueuedMealEntry[]> {
  if (!entry.userId) return [];
  const existing = await getQueuedMeals(entry.userId);
  if (existing.some((q) => q.clientMutationId === entry.clientMutationId)) {
    return existing;
  }

  const next: QueuedMealEntry[] = [
    ...existing,
    {
      ...entry,
      queuedAt: new Date().toISOString(),
      retryCount: 0,
    },
  ];
  await AsyncStorage.setItem(getOfflineQueueKey(entry.userId), JSON.stringify(next));
  return next;
}

export async function removeQueuedMeal(userId: string, clientMutationId: string): Promise<QueuedMealEntry[]> {
  if (!userId) return [];
  const existing = await getQueuedMeals(userId);
  const next = existing.filter((q) => q.clientMutationId !== clientMutationId);
  await AsyncStorage.setItem(getOfflineQueueKey(userId), JSON.stringify(next));
  return next;
}

export async function clearOfflineQueue(userId?: string): Promise<void> {
  if (userId) {
    await AsyncStorage.removeItem(getOfflineQueueKey(userId));
    return;
  }
  const allKeys = await AsyncStorage.getAllKeys();
  const queueKeys = allKeys.filter((k) => k.startsWith(QUEUE_KEY_PREFIX));
  if (queueKeys.length > 0) {
    await AsyncStorage.multiRemove(queueKeys);
  }
}

export async function flushOfflineQueue(
  userId: string,
  executor: (entry: QueuedMealEntry) => Promise<void>,
): Promise<{ synced: number; remaining: number }> {
  if (!userId) return { synced: 0, remaining: 0 };
  const queue = await getQueuedMeals(userId);
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;
  const remaining: QueuedMealEntry[] = [];

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      await executor(item);
      synced += 1;
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        // Stop draining further items while still offline; increment retryCount on stalled head.
        remaining.push({ ...item, retryCount: item.retryCount + 1 }, ...queue.slice(i + 1));
        break;
      }
      // Permanent validation/server rejection: drop after 3 failed attempts to avoid endless poisoning.
      if (item.retryCount + 1 < 3) {
        remaining.push({ ...item, retryCount: item.retryCount + 1 });
      }
    }
  }

  await AsyncStorage.setItem(getOfflineQueueKey(userId), JSON.stringify(remaining));
  return { synced, remaining: remaining.length };
}
