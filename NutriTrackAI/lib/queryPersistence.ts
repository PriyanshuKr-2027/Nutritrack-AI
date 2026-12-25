// lib/queryPersistence.ts
// React Query client + AsyncStorage persister so Dashboard/Trends/Favorites work offline.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';

// React Query handles browser visibility itself. Native resume should refresh stale queries too.
if (Platform.OS !== 'web') {
  focusManager.setEventListener(setFocused => {
    const subscription = AppState.addEventListener('change', state => setFocused(state === 'active'));
    return () => subscription.remove();
  });
}

export const QUERY_CACHE_STORAGE_KEY = 'NUTRITRACK_REACT_QUERY_CACHE_V1';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24, // 24 hours
      staleTime: 1000 * 30,
      retry: 1,
    },
  },
});

export const asyncStoragePersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: QUERY_CACHE_STORAGE_KEY,
  throttleTime: 1000,
});

export async function clearPersistedQueryCache(): Promise<void> {
  queryClient.clear();
  try {
    await AsyncStorage.removeItem(QUERY_CACHE_STORAGE_KEY);
  } catch {
    // non-fatal
  }
}
