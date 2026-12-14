// Bottom tabs: Home, Complaints, My channel, Profile (floating white bar).
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useOverdueBadge } from '../../lib/badge';
import { C, shadow } from '../../lib/theme';

const TABS: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap; iconActive: keyof typeof Ionicons.glyphMap }> = {
  index: { label: 'Home', icon: 'home-outline', iconActive: 'home' },
  complaints: { label: 'Complaints', icon: 'list-outline', iconActive: 'list' },
  channel: { label: 'My channel', icon: 'radio-outline', iconActive: 'radio' },
  profile: { label: 'Profile', icon: 'person-outline', iconActive: 'person' },
};

function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const overdue = useOverdueBadge();
  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]} pointerEvents="box-none">
      <View style={styles.bar}>
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === i;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };
          return (
            <Pressable key={route.key} onPress={onPress} style={[styles.item, focused && styles.itemActive]} accessibilityRole="tab" accessibilityState={{ selected: focused }}>
              <View>
                <Ionicons name={focused ? tab.iconActive : tab.icon} size={22} color={focused ? C.teal : C.ink2} />
                {route.name === 'complaints' && overdue > 0 ? (
                  <View style={styles.badge}><Text style={styles.badgeText}>{overdue > 99 ? '99+' : overdue}</Text></View>
                ) : null}
              </View>
              <Text style={[styles.label, focused && { color: C.teal, fontWeight: '700' }]} numberOfLines={1}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={props => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="complaints" />
      <Tabs.Screen name="channel" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14 },
  bar: {
    flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: 28, padding: 6,
    borderWidth: 1, borderColor: C.line, ...shadow, shadowOpacity: 0.1, elevation: 8,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderRadius: 22, gap: 3 },
  itemActive: { backgroundColor: C.tealSoft },
  label: { fontSize: 11.5, color: C.ink2, fontWeight: '500' },
  badge: {
    position: 'absolute', top: -6, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.red,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: '#FFFFFF',
  },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
});
