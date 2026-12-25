import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { localDay } from './dateUtils';

export function useLocalDay() {
  const [day, setDay] = useState(() => localDay());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      const next = localDay(now);
      setDay(current => current.today === next.today && current.timeZone === next.timeZone ? current : next);
      // Local midnight can be 23 or 25 hours away on clock-change days.
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime());
    };
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  return day;
}
