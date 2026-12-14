// Start screen: open Home if a session is saved, otherwise the login screen.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';
import { getToken } from '../lib/session';
import { C } from '../lib/theme';

export default function Index() {
  const [target, setTarget] = useState<'/(tabs)' | '/login' | null>(null);

  useEffect(() => {
    getToken().then(t => setTarget(t ? '/(tabs)' : '/login')).catch(() => setTarget('/login'));
  }, []);

  if (!target) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.teal} />
      </View>
    );
  }
  return <Redirect href={target} />;
}
