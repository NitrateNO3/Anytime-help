// Staff whose number works in several areas picks which area to open.
// Opened right after login (from=login) and from Settings > Switch area.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, StatusBar, Platform, BackHandler } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Toast from 'react-native-toast-message';
import { fetchStaffAreas, switchStaffArea, StaffArea } from '../utils/staffArea';

export default function StaffSelectAreaScreen() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromLogin = from === 'login';

  const [areas, setAreas] = useState<StaffArea[]>([]);
  const [currentId, setCurrentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const { areas: list, currentAccountId } = await fetchStaffAreas();
      // Only one area: nothing to choose
      if (list.length < 2) {
        router.replace('/staff');
        return;
      }
      setAreas(list);
      setCurrentId(currentAccountId);
    } catch (_) {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { load(); }, [load]);

  // Back goes to the staff home (the current area stays open)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (switchingId) return true;
      router.replace(fromLogin ? '/staff' : ('/staff-settings' as any));
      return true;
    });
    return () => sub.remove();
  }, [router, fromLogin, switchingId]);

  const choose = async (area: StaffArea) => {
    if (switchingId) return;
    if (area.account_id === currentId) {
      router.replace('/staff');
      return;
    }
    setSwitchingId(area.account_id);
    try {
      await switchStaffArea(area.account_id);
      Toast.show({ type: 'success', text1: 'Area changed', text2: `You are now working in ${area.area_name}` });
      // Drop screens that still show the old area, then open home fresh
      if (router.canDismiss()) router.dismissAll();
      router.replace('/staff');
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not switch', text2: err?.message || 'Please try again.' });
      setSwitchingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        {!fromLogin && (
          <TouchableOpacity
            onPress={() => !switchingId && router.replace('/staff-settings' as any)}
            style={styles.backBtn}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        <Text style={styles.headerTitle}>{fromLogin ? 'Choose your area' : 'Switch area'}</Text>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#1D4ED8" /></View>
      ) : failed ? (
        <View style={styles.center}>
          <Ionicons name="cloud-offline-outline" size={44} color="#9CA3AF" />
          <Text style={styles.emptyText}>Could not load your areas.</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={load}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
          {fromLogin && (
            <TouchableOpacity onPress={() => router.replace('/staff')} style={{ marginTop: 14 }}>
              <Text style={styles.skipText}>Continue</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.intro}>
            You work in {areas.length} areas. Pick the one you want to open. You can switch any time from Settings, and you get notifications from all of them.
          </Text>
          {areas.map((area) => {
            const isCurrent = area.account_id === currentId;
            const isSwitching = switchingId === area.account_id;
            return (
              <TouchableOpacity
                key={area.account_id}
                style={[styles.card, isCurrent && styles.cardActive]}
                activeOpacity={0.8}
                disabled={!!switchingId}
                onPress={() => choose(area)}
              >
                <View style={[styles.iconBox, isCurrent && styles.iconBoxActive]}>
                  <Ionicons name="business-outline" size={22} color={isCurrent ? '#FFFFFF' : '#1D4ED8'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.areaName} numberOfLines={1}>{area.area_name}</Text>
                  {isCurrent && <Text style={styles.currentLabel}>Open now</Text>}
                </View>
                {isSwitching ? (
                  <ActivityIndicator size="small" color="#1D4ED8" />
                ) : isCurrent ? (
                  <Ionicons name="checkmark-circle" size={24} color="#1D4ED8" />
                ) : (
                  <Ionicons name="chevron-forward" size={22} color="#9CA3AF" />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 24) : 56,
    paddingBottom: 14, paddingHorizontal: 20, backgroundColor: '#1D4ED8',
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyText: { marginTop: 12, fontSize: 15, color: '#4B5563' },
  retryBtn: { marginTop: 16, backgroundColor: '#1D4ED8', paddingHorizontal: 22, paddingVertical: 10, borderRadius: 20 },
  retryText: { color: '#FFFFFF', fontWeight: '600' },
  skipText: { color: '#1D4ED8', fontWeight: '600', fontSize: 15 },
  list: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 14, color: '#6B7280', lineHeight: 20, marginBottom: 16, marginHorizontal: 4 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, marginBottom: 12,
    borderWidth: 1.5, borderColor: 'transparent',
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  cardActive: { borderColor: '#1D4ED8', backgroundColor: '#EFF6FF' },
  iconBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#E0E7FF', alignItems: 'center', justifyContent: 'center' },
  iconBoxActive: { backgroundColor: '#1D4ED8' },
  areaName: { fontSize: 16, fontWeight: '700', color: '#111827' },
  currentLabel: { fontSize: 12, color: '#1D4ED8', fontWeight: '600', marginTop: 2 },
});
