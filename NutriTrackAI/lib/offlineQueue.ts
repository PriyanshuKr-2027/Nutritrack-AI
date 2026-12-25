// lib/offlineQueue.ts
// User-scoped persistent mutation queue for logging meals offline and syncing on reconnect.

import AsyncStorage from '@react-native-async-storage/async-storage';

export interface QueuedMealItem {
  detected?: string;
  provider?: string;
  candidate?: Record<string, number>;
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
  rejected?: boolean;
  // Older clients may already have sent this entry without a server receipt.
  receiptEnabled?: boolean;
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
  const raw = await AsyncStorage.getItem(getOfflineQueueKey(userId));
  if (raw === null) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(item => item?.userId !== userId || !item.clientMutationId)) {
    throw new Error('Could not read saved meals. Local data has been preserved.');
  }
  return parsed;
}

// Only serialize storage changes. Network requests must never block a new enqueue.
let writes = Promise.resolve();
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = writes.then(operation);
  writes = result.then(() => undefined, () => undefined);
  return result;
}

function updateQueue(userId: string, change: (queue: QueuedMealEntry[]) => QueuedMealEntry[]) {
  return serialize(async () => {
    const queue = await getQueuedMeals(userId);
    const next = change(queue);
    if (next !== queue) {
      await AsyncStorage.setItem(getOfflineQueueKey(userId), JSON.stringify(next));
    }
    return next;
  });
}

export function enqueueOfflineMeal(entry: Omit<QueuedMealEntry, 'queuedAt' | 'retryCount'>) {
  return updateQueue(entry.userId, queue => {
    if (queue.some(item => item.clientMutationId === entry.clientMutationId)) return queue;
    return [...queue, {
      ...entry, queuedAt: new Date().toISOString(), retryCount: 0, receiptEnabled: true,
    }];
  });
}

export function removeQueuedMeal(userId: string, clientMutationId: string) {
  return updateQueue(userId, queue => queue.filter(item => item.clientMutationId !== clientMutationId));
}

export function clearOfflineQueue(userId?: string) {
  return serialize(async () => {
    if (userId) return AsyncStorage.removeItem(getOfflineQueueKey(userId));
    const keys = await AsyncStorage.getAllKeys();
    const queueKeys = keys.filter(key => key.startsWith(QUEUE_KEY_PREFIX));
    if (queueKeys.length) await AsyncStorage.multiRemove(queueKeys);
  });
}

export async function flushOfflineQueue(
  userId: string,
  executor: (entry: QueuedMealEntry) => Promise<void>,
  retryId?: string,
): Promise<{ synced: number; remaining: number }> {
  const queue = await getQueuedMeals(userId);
  let synced = 0;
  for (const item of queue) {
    if (retryId ? retryId !== item.clientMutationId : item.rejected || !item.receiptEnabled) continue;
    try {
      await executor(item);
    } catch (error) {
      const offline = isLikelyNetworkError(error);
      await updateQueue(userId, current => current.map(entry =>
        entry.clientMutationId === item.clientMutationId
          ? { ...entry, retryCount: entry.retryCount + 1, rejected: !offline, receiptEnabled: true }
          : entry
      ));
      if (offline) break;
      continue;
    }
    await removeQueuedMeal(userId, item.clientMutationId);
    synced++;
  }
  return { synced, remaining: (await getQueuedMeals(userId)).length };
}
