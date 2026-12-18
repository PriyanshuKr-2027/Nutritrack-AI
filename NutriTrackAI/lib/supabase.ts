import React, { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import type { Session, User } from '@supabase/supabase-js';
import type { Database } from './database.types';

// ─── Env vars ─────────────────────────────────────────────────────────────────

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const rawAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isSupabaseConfigured = Boolean(rawUrl && rawAnonKey);

if (!isSupabaseConfigured) {
  console.warn(
    '[supabase] Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. ' +
      'Copy NutriTrackAI/.env.example to NutriTrackAI/.env and set your credentials.',
  );
}

// Placeholder prevents module-load crash when .env is absent; UI checks isSupabaseConfigured.
const supabaseUrl = rawUrl || 'https://placeholder.supabase.co';
const supabaseAnonKey = rawAnonKey || 'placeholder-anon-key';

// ─── Platform-safe & chunked auth storage adapter ─────────────────────────────
// Keeps auth tokens in native Keychain/Keystore via SecureStore while avoiding the
// ~2,048-byte item ceiling, and falls back to localStorage on web builds.

const CHUNK_SIZE = 1800;
const CHUNK_COUNT_PREFIX = '__chunks:';

async function clearSecureChunks(key: string): Promise<void> {
  const existing = await SecureStore.getItemAsync(key);
  if (existing && existing.startsWith(CHUNK_COUNT_PREFIX)) {
    const count = parseInt(existing.slice(CHUNK_COUNT_PREFIX.length), 10) || 0;
    for (let i = 0; i < count; i++) {
      await SecureStore.deleteItemAsync(`${key}__chunk_${i}`);
    }
  }
  await SecureStore.deleteItemAsync(key);
}

const AuthStorageAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      try {
        return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    }
    try {
      const value = await SecureStore.getItemAsync(key);
      if (!value) return null;
      if (!value.startsWith(CHUNK_COUNT_PREFIX)) return value;

      const count = parseInt(value.slice(CHUNK_COUNT_PREFIX.length), 10) || 0;
      const chunks: string[] = [];
      for (let i = 0; i < count; i++) {
        const part = await SecureStore.getItemAsync(`${key}__chunk_${i}`);
        if (part === null) return null;
        chunks.push(part);
      }
      return chunks.join('');
    } catch {
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      try {
        if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
      } catch {
        // ignore storage quota errors
      }
      return;
    }
    await clearSecureChunks(key);
    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      return;
    }
    const count = Math.ceil(value.length / CHUNK_SIZE);
    for (let i = 0; i < count; i++) {
      await SecureStore.setItemAsync(
        `${key}__chunk_${i}`,
        value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      );
    }
    await SecureStore.setItemAsync(key, `${CHUNK_COUNT_PREFIX}${count}`);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      try {
        if (typeof window !== 'undefined') window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return;
    }
    await clearSecureChunks(key);
  },
};

// ─── Supabase client ──────────────────────────────────────────────────────────

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AuthStorageAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// ─── Shared SessionProvider & useSession hook ─────────────────────────────────

interface SessionState {
  session: Session | null;
  user: User | null;
  loading: boolean;
}

const SessionContext = createContext<SessionState | null>(null);

function useSessionSource(): SessionState {
  const [state, setState] = useState<SessionState>({
    session: null,
    user: null,
    loading: true,
  });

  useEffect(() => {
    let isMounted = true;

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (isMounted) {
          setState({ session, user: session?.user ?? null, loading: false });
        }
      })
      .catch(() => {
        if (isMounted) {
          setState({ session: null, user: null, loading: false });
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (isMounted) {
        setState({ session, user: session?.user ?? null, loading: false });
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  return state;
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const value = useSessionSource();
  return React.createElement(SessionContext.Provider, { value }, children);
}

/**
 * Returns the current Supabase session and user from the shared SessionProvider.
 */
export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (ctx) return ctx;
  // Safe fallback if a test renders a component without SessionProvider
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useSessionSource();
}
