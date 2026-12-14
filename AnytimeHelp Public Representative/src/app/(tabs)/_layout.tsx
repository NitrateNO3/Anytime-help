// Bottom tabs: Home, Complaints, My channel, Profile.
// The frosted glass bar (components/GlassTabBar) is drawn next to <Tabs>, not
// inside it: the screens sit in a BlurTargetView so Android 12+ can blur what
// scrolls behind the bar, without blurring the bar itself.
import React, { ComponentRef, useRef } from 'react';
import { View } from 'react-native';
import { Tabs } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import GlassTabBar from '../../components/GlassTabBar';
import { C } from '../../lib/theme';

export default function TabsLayout() {
  const screensRef = useRef<ComponentRef<typeof View>>(null);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <BlurTargetView ref={screensRef} style={{ flex: 1 }}>
        <Tabs screenOptions={{ headerShown: false }} tabBar={() => null}>
          <Tabs.Screen name="index" />
          <Tabs.Screen name="complaints" />
          <Tabs.Screen name="channel" />
          <Tabs.Screen name="profile" />
        </Tabs>
      </BlurTargetView>
      <GlassTabBar blurTarget={screensRef} />
    </View>
  );
}
