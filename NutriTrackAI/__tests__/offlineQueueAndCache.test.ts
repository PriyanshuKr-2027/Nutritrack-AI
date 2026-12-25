import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockStore = new Map<string, string>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      mockStore.set(k, v);
    },
    removeItem: async (k: string) => {
      mockStore.delete(k);
    },
    getAllKeys: async () => Array.from(mockStore.keys()),
    multiRemove: async (keys: string[]) => {
      keys.forEach((k) => mockStore.delete(k));
    },
  },
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
  },
}));

import { isWithinCircularMinutes } from '../lib/mealCache';
import {
  enqueueOfflineMeal,
  getQueuedMeals,
  flushOfflineQueue,
  clearOfflineQueue,
  getOfflineQueueKey,
} from '../lib/offlineQueue';

describe('offlineQueue & mealCache', () => {
  beforeEach(() => {
    mockStore.clear();
  });

  it('matches circular +/- 90 minute windows correctly', () => {
    expect(isWithinCircularMinutes(10 * 60 + 55, 12 * 60 + 5)).toBe(true);
    expect(isWithinCircularMinutes(10 * 60 + 5, 11 * 60 + 55)).toBe(false);
    expect(isWithinCircularMinutes(23 * 60 + 30, 1 * 60)).toBe(true);
    expect(isWithinCircularMinutes(23 * 60, 1 * 60)).toBe(false);
  });

  const baseEntry = {
    clientMutationId: 'mut_1',
    userId: 'user_a',
    mealType: 'lunch',
    loggedAt: '2026-12-18T12:00:00Z',
    dayStart: '2026-12-18T00:00:00Z',
    dayEnd: '2026-12-18T23:59:59Z',
    detectionSource: 'manual' as const,
    items: [
      {
        food_name: 'Dal tadka',
        food_source: 'ifct',
        quantity: 1,
        weight_g: 150,
        calories: 173,
        protein_g: 9,
        carbs_g: 24,
        fat_g: 4.5,
        fiber_g: 3.8,
      },
    ],
    label: null,
  };

  it('deduplicates queued mutations and flushes sequentially with retry safety', async () => {
    await enqueueOfflineMeal(baseEntry);
    await enqueueOfflineMeal(baseEntry); // duplicate mutation ID ignored
    await enqueueOfflineMeal({ ...baseEntry, clientMutationId: 'mut_2' });

    expect((await getQueuedMeals('user_a')).length).toBe(2);

    // Simulate network failure on second item
    let calls = 0;
    const res1 = await flushOfflineQueue('user_a', async () => {
      calls++;
      if (calls === 2) throw new Error('Network request failed');
    });
    expect(res1).toEqual({ synced: 1, remaining: 1 });

    // Succeed remaining item on reconnect
    const res2 = await flushOfflineQueue('user_a', async () => {});
    expect(res2).toEqual({ synced: 1, remaining: 0 });

    await clearOfflineQueue('user_a');
    expect((await getQueuedMeals('user_a')).length).toBe(0);
  });

  it('keeps enqueues during a flush and concurrent enqueues', async () => {
    await enqueueOfflineMeal(baseEntry);
    const result = await flushOfflineQueue('user_a', async () => {
      await Promise.all(['B', 'C'].map(clientMutationId =>
        enqueueOfflineMeal({ ...baseEntry, clientMutationId })
      ));
    });
    expect(result).toEqual({ synced: 1, remaining: 2 });
    expect((await getQueuedMeals('user_a')).map(entry => entry.clientMutationId)).toEqual(['B', 'C']);
  });

  it('retains rejected meals until a deliberate retry succeeds', async () => {
    await enqueueOfflineMeal(baseEntry);
    const reject = async () => { throw new Error('Rejected'); };
    for (let i = 0; i < 4; i++) {
      await flushOfflineQueue('user_a', reject, baseEntry.clientMutationId);
    }
    const executor = vi.fn(async () => {});
    expect(await flushOfflineQueue('user_a', executor)).toEqual({ synced: 0, remaining: 1 });
    expect(executor).not.toHaveBeenCalled();
    await flushOfflineQueue('user_a', executor, baseEntry.clientMutationId);
    expect(executor).toHaveBeenCalledWith(expect.objectContaining({ clientMutationId: 'mut_1' }));
    expect(await getQueuedMeals('user_a')).toEqual([]);
  });

  it('preserves unreadable storage and requires review of pre-receipt entries', async () => {
    const key = getOfflineQueueKey('user_a');
    mockStore.set(key, '{');
    await expect(enqueueOfflineMeal(baseEntry)).rejects.toThrow();
    expect(mockStore.get(key)).toBe('{');
    mockStore.set(key, JSON.stringify([{ ...baseEntry, retryCount: 0 }]));
    const executor = vi.fn(async () => {});
    await flushOfflineQueue('user_a', executor);
    expect(executor).not.toHaveBeenCalled();
    await flushOfflineQueue('user_a', executor, baseEntry.clientMutationId);
    expect(executor).toHaveBeenCalledTimes(1);
  });
});
