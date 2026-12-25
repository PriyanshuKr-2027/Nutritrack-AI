import React, { useEffect, useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';

type RecoveryState = 'checking' | 'invalid' | 'ready' | 'saved' | null;

export function usePasswordRecovery() {
  const [state, setState] = useState<RecoveryState>(null);
  useEffect(() => {
    let active = true;
    let latest: string | null = null;
    const open = async (url: string | null) => {
      if (!url || !/^nutritrackai:\/\/reset-password\/?(?:[?#]|$)/i.test(url) || latest === url) return;
      latest = url;
      setState('checking');
      try {
        const params = new URLSearchParams(url.split(/[?#]/).slice(1).join('&'));
        const access = params.get('access_token');
        const refresh = params.get('refresh_token');
        const code = params.get('code');
        if (params.has('error')) throw new Error();
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (params.get('type') === 'recovery' && access && refresh) {
          const { error } = await supabase.auth.setSession({ access_token: access, refresh_token: refresh });
          if (error) throw error;
        } else {
          throw new Error();
        }
        if (active && latest === url) setState('ready');
      } catch {
        if (active && latest === url) setState('invalid');
      }
    };
    const listener = Linking.addEventListener('url', event => void open(event.url));
    Linking.getInitialURL().then(url => {
      if (active && !latest) void open(url);
    }).catch(() => {});
    return () => {
      active = false;
      listener.remove();
    };
  }, []);
  return { state, setState };
}

export function PasswordRecovery({ state, setState }: ReturnType<typeof usePasswordRecovery>) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setSaving(true);
    try {
      const result = await supabase.auth.updateUser({ password });
      if (result.error) throw result.error;
      setPassword('');
      setConfirm('');
      setState('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your password. Try again.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <View className="flex-1 justify-center bg-black px-6 gap-4">
      <Text className="text-white text-2xl font-bold">
        {state === 'saved' ? 'Password updated' : state === 'invalid' ? 'This link is invalid or expired. Request a new email.' :
          state === 'checking' ? 'Checking reset link…' : 'Choose a new password'}
      </Text>
      {state === 'ready' && <>
        <TextInput secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword}
          placeholder="New password" placeholderTextColor="#aaa" className="bg-zinc-900 rounded-xl p-4 text-white" />
        <TextInput secureTextEntry autoCapitalize="none" value={confirm} onChangeText={setConfirm}
          placeholder="Confirm password" placeholderTextColor="#aaa" className="bg-zinc-900 rounded-xl p-4 text-white" />
        {!!error && <Text accessibilityRole="alert" className="text-red-400">{error}</Text>}
        <Pressable disabled={saving} onPress={save} className="rounded-full bg-green-500 p-4">
          <Text className="text-center font-bold">{saving ? 'Saving…' : 'Update password'}</Text>
        </Pressable>
      </>}
      {state !== 'checking' && <Pressable disabled={saving} onPress={() => setState(null)} className="p-4">
        <Text className="text-center text-white">{state === 'ready' ? 'Cancel' : 'Continue'}</Text>
      </Pressable>}
    </View>
  );
}
