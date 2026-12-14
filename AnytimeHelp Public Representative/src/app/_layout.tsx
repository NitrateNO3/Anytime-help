import React, { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppAlertProvider, useAppAlert } from '../components/AppAlert';
import { setSignedOutHandler } from '../lib/api';
import { C } from '../lib/theme';

// When the server ends the session (e.g. the Super Admin turned off app access),
// go back to the login screen with the server's friendly message.
function SignedOutWatcher() {
  const router = useRouter();
  const { toast } = useAppAlert();
  useEffect(() => {
    setSignedOutHandler((msg) => {
      router.replace('/login');
      if (msg) toast(msg, 'error');
    });
  }, [router, toast]);
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppAlertProvider>
        <StatusBar style="dark" />
        <SignedOutWatcher />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="login" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="complaint/[id]" />
          <Stack.Screen name="compose" options={{ presentation: 'modal' }} />
        </Stack>
      </AppAlertProvider>
    </SafeAreaProvider>
  );
}
