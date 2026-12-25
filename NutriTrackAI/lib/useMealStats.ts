import { useQuery } from '@tanstack/react-query';
import { computeDayStreaks, type LocalDay } from './dateUtils';
import { queryKeys } from './queryKeys';
import { supabase } from './supabase';

export function useMealStats(userId: string | undefined, day: LocalDay) {
  return useQuery({
    queryKey: queryKeys.profileStats(userId, day),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('meal_activity_stats', {
        p_today: day.today,
        p_tz: day.timeZone,
      }).single();
      if (error) throw error;
      return {
        ...computeDayStreaks(new Set(data.logged_days), day.today),
        totalMeals: data.total_meals,
        avgCalories: Math.round(data.avg_calories),
      };
    },
  });
}
