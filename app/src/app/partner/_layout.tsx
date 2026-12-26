// AnytimeHelp Officials: partner workspaces (hospitals and shops).
import React from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import Blocked from '../../components/partner/Blocked';
import { PartnerProvider } from '../../components/partner/store';
import { C, PartnerToast } from '../../components/partner/ui';

export default function PartnerLayout() {
  return (
    <PartnerProvider renderBlocked={(state) => <Blocked {...state} />}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
          {/* The discount is already recorded: no swiping back into the bill */}
          <Stack.Screen name="applied" options={{ gestureEnabled: false }} />
        </Stack>
        <PartnerToast />
      </View>
    </PartnerProvider>
  );
}
