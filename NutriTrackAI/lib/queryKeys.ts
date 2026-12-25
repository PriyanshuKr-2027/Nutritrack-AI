// lib/queryKeys.ts
// Centralized React Query cache keys and invalidation helpers.

import type { LocalDay } from './dateUtils';
import type { QueryClient } from '@tanstack/react-query';

export const queryKeys = {
  dashboardRoot: ['dashboard'] as const,
  dashboard: (userId: string | undefined, day: LocalDay) => ['dashboard', userId, day] as const,
  historyRoot: ['historyMeals'] as const,
  history: (userId?: string) => ['historyMeals', userId] as const,
  dayStatsRoot: ['dayStats'] as const,
  dayStats: (userId?: string, date?: string) => ['dayStats', userId, date] as const,
  mealRoot: ['meal'] as const,
  meal: (mealId?: string) => ['meal', mealId] as const,
  trendsRoot: ['trends'] as const,
  trends: (userId: string | undefined, days: number, day: LocalDay) => ['trends', userId, days, day] as const,
  profileRoot: ['profile'] as const,
  profile: (userId?: string) => ['profile', userId] as const,
  profileStatsRoot: ['profileStats'] as const,
  profileStats: (userId: string | undefined, day: LocalDay) => ['profileStats', userId, day] as const,
  favoritesRoot: ['favorites'] as const,
  favorites: (userId?: string) => ['favorites', userId] as const,
  yesterdayMealsRoot: ['yesterdayMeals'] as const,
  yesterdayMeals: (userId: string | undefined, day: LocalDay) => ['yesterdayMeals', userId, day] as const,
};

export async function invalidateMealQueries(
  queryClient: QueryClient,
  mealId?: string,
): Promise<void> {
  const tasks = [
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.historyRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dayStatsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.trendsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.profileStatsRoot }),
    queryClient.invalidateQueries({ queryKey: queryKeys.yesterdayMealsRoot }),
  ];
  if (mealId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: queryKeys.meal(mealId) }));
  }
  await Promise.all(tasks);
}
