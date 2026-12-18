// lib/useMealLogger.ts
// Meal persistence hook supporting fiber/sugar/sodium, offline queueing, and background reconnect sync.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { getLocalDateString, getLocalDayRangeUtc } from './dateUtils';
import { getFoodCategoryUri } from './foodVisuals';
import { createUniqueFoodId } from './nutritionLookup';
import {
  enqueueOfflineMeal,
  flushOfflineQueue,
  getQueuedMeals,
  isLikelyNetworkError,
  type QueuedLabelPayload,
  type QueuedMealEntry,
  type QueuedMealItem,
} from './offlineQueue';
import { invalidateMealQueries, queryKeys } from './queryKeys';
import { useNetInfo } from './useNetInfo';

export async function executeMealPersist(entry: {
  userId: string;
  mealType: string;
  loggedAt: string;
  dayStart: string;
  dayEnd: string;
  detectionSource: 'manual' | 'photo' | 'voice' | 'label';
  items: QueuedMealItem[];
  label?: QueuedLabelPayload | null;
}): Promise<void> {
  const { error: rpcError } = await supabase.rpc('log_meal_with_items', {
    p_meal_type: entry.mealType,
    p_logged_at: entry.loggedAt,
    p_day_start: entry.dayStart,
    p_day_end: entry.dayEnd,
    p_detection_source: entry.detectionSource,
    p_items: entry.items as any,
    p_label: (entry.label ?? null) as any,
  });

  if (!rpcError) return;
  if (rpcError.code !== 'PGRST202') throw rpcError;

  let { data: meal, error: mealError } = await supabase
    .from('meals')
    .select('id')
    .eq('user_id', entry.userId)
    .gte('logged_at', entry.dayStart)
    .lte('logged_at', entry.dayEnd)
    .eq('meal_type', entry.mealType)
    .order('logged_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (mealError && mealError.code !== 'PGRST116') throw mealError;

  if (!meal) {
    const { data: newMeal, error: insertMealErr } = await supabase
      .from('meals')
      .insert({
        user_id: entry.userId,
        logged_at: entry.loggedAt,
        meal_type: entry.mealType,
        detection_source: entry.detectionSource,
      })
      .select('id')
      .single();
    if (insertMealErr) throw insertMealErr;
    meal = newMeal;
  }

  const insertedItemsPayload = entry.items.map((i) => ({ ...i, meal_id: meal!.id }));
  const { data: insertedItems, error: itemsErr } = await supabase
    .from('meal_items')
    .insert(insertedItemsPayload)
    .select('id');
  if (itemsErr) throw itemsErr;

  if (entry.label && insertedItems && insertedItems[0]) {
    const { error: lnErr } = await supabase.from('label_nutrients').insert({
      meal_item_id: insertedItems[0].id,
      ...entry.label,
    });
    if (lnErr) throw lnErr;
  }

  const { data: allItems } = await supabase
    .from('meal_items')
    .select('calories, protein_g, carbs_g, fat_g, fiber_g')
    .eq('meal_id', meal.id);

  if (allItems) {
    const totals = allItems.reduce(
      (acc, curr: any) => {
        acc.cal += Number(curr.calories || 0);
        acc.p += Number(curr.protein_g || 0);
        acc.c += Number(curr.carbs_g || 0);
        acc.f += Number(curr.fat_g || 0);
        acc.fib += Number(curr.fiber_g || 0);
        return acc;
      },
      { cal: 0, p: 0, c: 0, f: 0, fib: 0 },
    );

    await supabase
      .from('meals')
      .update({
        total_calories: Math.round(totals.cal),
        total_protein_g: Math.round(totals.p * 10) / 10,
        total_carbs_g: Math.round(totals.c * 10) / 10,
        total_fat_g: Math.round(totals.f * 10) / 10,
        total_fiber_g: Math.round(totals.fib * 10) / 10,
      })
      .eq('id', meal.id);
  }
}

export function useMealLogger(
  userId?: string,
  onSyncNotice?: (msg: string) => void,
) {
  const queryClient = useQueryClient();
  const { isConnected } = useNetInfo();
  const [pendingCount, setPendingCount] = useState(0);
  const syncingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    if (!userId) {
      setPendingCount(0);
      return;
    }
    const items = await getQueuedMeals(userId);
    setPendingCount(items.length);
  }, [userId]);

  const syncPendingMeals = useCallback(async (): Promise<{ synced: number; remaining: number }> => {
    if (!userId || syncingRef.current) return { synced: 0, remaining: pendingCount };
    syncingRef.current = true;
    try {
      const result = await flushOfflineQueue(userId, executeMealPersist);
      setPendingCount(result.remaining);
      if (result.synced > 0) {
        await invalidateMealQueries(queryClient);
        onSyncNotice?.(
          `Synced ${result.synced} offline meal${result.synced > 1 ? 's' : ''}`,
        );
      }
      return result;
    } finally {
      syncingRef.current = false;
    }
  }, [userId, pendingCount, queryClient, onSyncNotice]);

  useEffect(() => {
    refreshPendingCount();
  }, [refreshPendingCount]);

  useEffect(() => {
    if (userId && isConnected) {
      syncPendingMeals().catch(() => {});
    }
  }, [userId, isConnected, syncPendingMeals]);

  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isConnected) {
        syncPendingMeals().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [userId, isConnected, syncPendingMeals]);

  const applyOptimisticDashboardUpdate = useCallback(
    (entry: QueuedMealEntry) => {
      if (!userId) return;
      queryClient.setQueryData(queryKeys.dashboard(userId), (prev: any) => {
        if (!prev) return prev;
        const addCal = entry.items.reduce((s, i) => s + Math.round(i.calories || 0), 0);
        const addP = entry.items.reduce((s, i) => s + Math.round(i.protein_g || 0), 0);
        const addC = entry.items.reduce((s, i) => s + Math.round(i.carbs_g || 0), 0);
        const addF = entry.items.reduce((s, i) => s + Math.round(i.fat_g || 0), 0);
        const addFib = entry.items.reduce((s, i) => s + Math.round(i.fiber_g || 0), 0);

        const timeStr = new Date(entry.loggedAt).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        });
        const sub =
          entry.mealType.charAt(0).toUpperCase() + entry.mealType.slice(1);
        const newCards = entry.items.map((it, idx) => ({
          id: `${entry.clientMutationId}_${idx}`,
          mealId: null,
          title: it.food_name,
          sub: `${sub} (queued)`,
          time: timeStr,
          cal: Math.round(it.calories || 0),
          img: getFoodCategoryUri(it.food_name),
        }));

        return {
          ...prev,
          consumed: {
            cal: (prev.consumed?.cal || 0) + addCal,
            p: (prev.consumed?.p || 0) + addP,
            c: (prev.consumed?.c || 0) + addC,
            f: (prev.consumed?.f || 0) + addF,
            fib: (prev.consumed?.fib || 0) + addFib,
          },
          recentMeals: [...newCards.reverse(), ...(prev.recentMeals || [])],
        };
      });
    },
    [userId, queryClient],
  );

  const persistMealWithOfflineFallback = useCallback(
    async (
      mealTypeRaw: string,
      detectionSource: 'manual' | 'photo' | 'voice' | 'label',
      items: QueuedMealItem[],
      label: QueuedLabelPayload | null = null,
    ): Promise<{ queued: boolean }> => {
      if (!userId) throw new Error('Not authenticated');

      const mealType = mealTypeRaw.toLowerCase();
      const loggedAt = new Date().toISOString();
      const { startIso, endIso } = getLocalDayRangeUtc(getLocalDateString());

      const entry: QueuedMealEntry = {
        clientMutationId: createUniqueFoodId('mealmut'),
        userId,
        mealType,
        loggedAt,
        dayStart: startIso,
        dayEnd: endIso,
        detectionSource,
        items,
        label,
        queuedAt: loggedAt,
        retryCount: 0,
      };

      if (!isConnected) {
        const next = await enqueueOfflineMeal(entry);
        setPendingCount(next.length);
        applyOptimisticDashboardUpdate(entry);
        return { queued: true };
      }

      try {
        await executeMealPersist(entry);
        await invalidateMealQueries(queryClient);
        return { queued: false };
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const next = await enqueueOfflineMeal(entry);
          setPendingCount(next.length);
          applyOptimisticDashboardUpdate(entry);
          return { queued: true };
        }
        throw err;
      }
    },
    [userId, isConnected, queryClient, applyOptimisticDashboardUpdate],
  );

  return {
    pendingCount,
    isConnected,
    syncPendingMeals,
    refreshPendingCount,
    persistMealWithOfflineFallback,
  };
}
