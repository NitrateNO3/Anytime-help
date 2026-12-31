// White title bar shared by the staff pages: back button, title, optional sub line.
// It adds the status bar space itself, so the page around it must not add it again.
import React, { ReactNode } from 'react';
import { StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ScreenHeader({ title, subtitle, onBack, right }: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
      <StatusBar barStyle="dark-content" />
      {onBack && (
        <TouchableOpacity onPress={onBack} style={styles.back} activeOpacity={0.7} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color="#0F172A" />
        </TouchableOpacity>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
        {!!subtitle && <Text style={styles.sub} numberOfLines={1}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E6EAF1' },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F4F9', alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minHeight: 40, justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800', letterSpacing: -0.2, color: '#0F172A' },
  sub: { fontSize: 13, color: '#64748B', marginTop: 1 },
});
