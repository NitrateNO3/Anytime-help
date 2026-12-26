// Shown while the workspaces load, when that fails, or when this number has none
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { useRouter } from 'expo-router';
import type { ApiError } from './api';
import { Button, C, Logo } from './ui';

// Same sign-out as the other settings screens
export function usePartnerLogout() {
  const router = useRouter();
  return async () => {
    const user = await savedUser();
    if (user?.id) {
      await fetch('https://api.anytimehelp.co.in/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id }),
      }).catch((e) => console.error('Error logging out from server', e));
    }
    await import('../../services/pushNotifications').then((m) => m.clearPushTokenOnBackend()).catch(() => {});
    await SecureStore.deleteItemAsync('userToken');
    await SecureStore.deleteItemAsync('userData');
    router.replace('/' as any);
  };
}

export async function savedUser(): Promise<any> {
  try {
    return JSON.parse((await SecureStore.getItemAsync('userData')) || 'null');
  } catch {
    return null;
  }
}

export default function Blocked({ loading, error, retry }: { loading: boolean; error: ApiError | null; retry: () => void }) {
  const logout = usePartnerLogout();
  if (loading) return <View style={s.screen}><StatusBar style="dark" /><ActivityIndicator size="large" color={C.blue} /></View>;
  return (
    <View style={s.screen}>
      <StatusBar style="dark" />
      <Logo size={76} radius={24} />
      <Text style={{ fontSize: 19, fontWeight: '800', color: C.ink, textAlign: 'center' }}>{error ? 'Could not open your workspace' : 'No partner workspace'}</Text>
      <Text style={{ fontSize: 14, lineHeight: 21, color: C.muted, textAlign: 'center' }}>
        {error ? error.message : 'This number is not linked to a partner hospital or shop. Ask your admin to add you.'}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
        <Button label="Log out" kind="outline" onPress={logout} />
        <Button label="Try again" onPress={retry} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28, backgroundColor: C.bg },
});
