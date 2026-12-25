// lib/useMealLogger.ts
// Meal persistence hook supporting fiber/sugar/sodium, offline queueing, and background reconnect sync.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { localDay, getLocalDayRangeUtc } from './dateUtils';
import { getFoodCategoryUri } from './foodVisuals';
import { createUniqueFoodId } from './nutritionLookup';
import {
  enqueueOfflineMeal,
  flushOfflineQueue,
  getQueuedMeals,
  removeQueuedMeal,
  type QueuedLabelPayload,
  type QueuedMealEntry,
  type QueuedMealItem,
} from './offlineQueue';
import { invalidateMealQueries, queryKeys } from './queryKeys';
import { useNetInfo } from './useNetInfo';

export async function executeMealPersist(entry: QueuedMealEntry): Promise<void> {
  const { error } = await supabase.rpc('log_meal_once', {
    p_user_id: entry.userId,
    p_mutation_id: entry.clientMutationId,
    p_meal_type: entry.mealType,
    p_logged_at: entry.loggedAt,
    p_day_start: entry.dayStart,
    p_day_end: entry.dayEnd,
    p_detection_source: entry.detectionSource,
    p_items: entry.items as any,
    p_label: (entry.label ?? null) as any,
  });

  if (error) throw error;
  if (entry.detectionSource === 'photo' && entry.items.some(i => i.detected)) {
    // The meal is already committed. Optional feedback must not block offline sync.
    try {
      const { error: feedbackError } = await supabase.rpc('record_photo_choices', {
        p_mutation_id: entry.clientMutationId, p_items: entry.items as any,
      });
      if (feedbackError) console.warn('Photo feedback unavailable', feedbackError.code);
    } catch {
      console.warn('Photo feedback unavailable');
    }
  }
}

export function useMealLogger(
  userId?: string,
  onSyncNotice?: (msg: string) => void,
) {
  const queryClient = useQueryClient();
  const { isConnected } = useNetInfo();
  const [pendingCount, setPendingCount] = useState(0);
  const syncTail = useRef(Promise.resolve());
  const submitting = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    const items = userId ? await getQueuedMeals(userId) : [];
    setPendingCount(items.length);
    return items;
  }, [userId]);

  const storageError = useCallback(() => {
    onSyncNotice?.('Could not access pending meals. Check device storage and retry.');
  }, [onSyncNotice]);

  const syncPendingMeals = useCallback((retryId?: string) => {
    const run = syncTail.current.then(async () => {
      if (!userId) return;
      const result = await flushOfflineQueue(userId, executeMealPersist, retryId);
      setPendingCount(result.remaining);
      if (result.synced) {
        await invalidateMealQueries(queryClient);
        if (!retryId) onSyncNotice?.(`Synced ${result.synced} pending meal(s)`);
      }
    });
    syncTail.current = run.catch(storageError);
    return syncTail.current;
  }, [userId, queryClient, onSyncNotice, storageError]);

  const reviewPendingMeals = async () => {
    if (!userId) return;
    try {
      await syncPendingMeals();
      const pending = await refreshPendingCount();
      const item = pending.find(entry => entry.rejected || !entry.receiptEnabled);
      if (!item) {
        if (pending.length) onSyncNotice?.('Still waiting to sync. Check your connection.');
        return;
      }
      const details = item.items.map(food => food.food_name).join(', ');
      const reason = item.receiptEnabled
        ? 'Sync failed. Retry or discard this local copy.'
        : 'This older entry may already be in History. Check before retrying to avoid a duplicate.';
      const message = `${new Date(item.loggedAt).toLocaleString()} · ${details}\n${reason}`;
      const retry = async () => {
        await syncPendingMeals(item.clientMutationId);
        const remaining = await refreshPendingCount();
        onSyncNotice?.(remaining.some(entry => entry.clientMutationId === item.clientMutationId)
          ? 'Meal is still pending.' : 'Meal synced.');
      };
      const discard = async () => {
        await removeQueuedMeal(userId, item.clientMutationId);
        await refreshPendingCount();
        await invalidateMealQueries(queryClient);
      };
      if (Platform.OS === 'web') {
        if (window.confirm(`${message}\nRetry this meal?`)) await retry();
        else if (window.confirm('Discard this local copy? Cancel to keep it.')) await discard();
        return;
      }
      Alert.alert('Review pending meal', message, [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => discard().catch(storageError) },
        { text: 'Retry', onPress: () => retry().catch(storageError) },
      ]);
    } catch {
      storageError();
    }
  };

  useEffect(() => {
    refreshPendingCount().catch(storageError);
  }, [refreshPendingCount, storageError]);

  useEffect(() => {
    if (userId && isConnected) {
      void syncPendingMeals();
    }
  }, [userId, isConnected, syncPendingMeals]);

  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isConnected) {
        void syncPendingMeals();
      }
    });
    return () => sub.remove();
  }, [userId, isConnected, syncPendingMeals]);

  const applyOptimisticDashboardUpdate = useCallback(
    (entry: QueuedMealEntry) => {
      if (!userId) return;
      queryClient.setQueryData(queryKeys.dashboard(userId, localDay(new Date(entry.loggedAt))), (prev: any) => {
        if (!prev) return prev;
        const addCal = entry.items.reduce((s, i) => s + Number(i.calories || 0), 0);
        const addP = entry.items.reduce((s, i) => s + Number(i.protein_g || 0), 0);
        const addC = entry.items.reduce((s, i) => s + Number(i.carbs_g || 0), 0);
        const addF = entry.items.reduce((s, i) => s + Number(i.fat_g || 0), 0);
        const addFib = entry.items.reduce((s, i) => s + Number(i.fiber_g || 0), 0);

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
      const { startIso, endIso } = getLocalDayRangeUtc(localDay(new Date(loggedAt)).today);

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

      if (submitting.current) throw new Error('A meal is already being saved.');
      submitting.current = true;
      try {
        // Persist before sending so a crash after commit replays the same ID.
        const next = await enqueueOfflineMeal(entry);
        setPendingCount(next.length);
        if (isConnected) {
          await syncPendingMeals(entry.clientMutationId);
          const pending = await refreshPendingCount().catch(() => next);
          if (!pending.some(item => item.clientMutationId === entry.clientMutationId)) {
            return { queued: false };
          }
        }
        applyOptimisticDashboardUpdate(entry);
        return { queued: true };
      } finally {
        submitting.current = false;
      }
    },
    [userId, isConnected, syncPendingMeals, refreshPendingCount, applyOptimisticDashboardUpdate],
  );

  return {
    pendingCount,
    isConnected,
    reviewPendingMeals,
    refreshPendingCount,
    persistMealWithOfflineFallback,
  };
}
