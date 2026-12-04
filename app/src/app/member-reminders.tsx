// Reminders page (bell icon on the member home): fee reminders the area
// admin sent from the admin panel, newest first. Opening the page marks them
// as read, which clears the number on the bell.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, StatusBar, BackHandler } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';

const API_URL = 'https://api.anytimehelp.co.in/api';

type Reminder = {
  _id: string;
  title: string;
  message: string;
  read_at: string | null;
  createdAt: string;
  sent_by_name?: string;
};

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
};

export default function MemberReminders() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/member' as any);
  }, [router]);

  const load = useCallback(async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (!token) return;
      const headers = { 'x-auth-token': token };
      const res = await axios.get(`${API_URL}/member-fees/my-reminders`, { headers });
      setReminders(res.data?.reminders || []);
      setFailed(false);
      if (res.data?.unread > 0) {
        // Seen now: clears the number on the bell
        axios.post(`${API_URL}/member-fees/my-reminders/read`, {}, { headers }).catch((e) => {
          console.log('Error marking reminders read:', e?.message);
        });
      }
    } catch (e: any) {
      console.log('Error loading reminders:', e?.message);
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
      return () => sub.remove();
    }, [load, goBack])
  );

  const renderItem = ({ item }: { item: Reminder }) => {
    const unread = !item.read_at;
    return (
      <View style={[styles.card, unread && styles.cardUnread]}>
        <View style={styles.cardTop}>
          <View style={styles.iconCircle}>
            <Ionicons name="wallet-outline" size={19} color="#2563EB" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.dateText}>{formatWhen(item.createdAt)}</Text>
          </View>
          {unread && (
            <View style={styles.newPill}>
              <Text style={styles.newPillText}>New</Text>
            </View>
          )}
        </View>
        <Text style={styles.cardMessage}>{item.message}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" />

      <View style={[styles.headerBar, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={goBack} style={styles.backButton} activeOpacity={0.7} hitSlop={12}>
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Reminders</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#0F172A" />
        </View>
      ) : (
        <FlatList
          data={reminders}
          keyExtractor={(r) => r._id}
          renderItem={renderItem}
          contentContainerStyle={reminders.length ? styles.listContent : styles.emptyContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={['#0F172A']} />}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name={failed ? 'cloud-offline-outline' : 'notifications-outline'} size={32} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>{failed ? 'Could not load reminders' : 'No reminders'}</Text>
              <Text style={styles.emptySub}>
                {failed ? 'Please check your internet and pull down to try again.' : 'Reminders from your RWA committee will show here.'}
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    backgroundColor: '#0F172A',
    zIndex: 1,
  },
  backButton: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF', textAlign: 'center', flex: 1 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 16 },
  emptyContent: { flexGrow: 1, justifyContent: 'center', padding: 24 },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardUnread: { borderColor: '#BFDBFE', backgroundColor: '#F8FBFF' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  iconCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#DBEAFE', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15.5, fontWeight: '700', color: '#0F172A' },
  dateText: { fontSize: 12, color: '#94A3B8', fontWeight: '500', marginTop: 2 },
  newPill: { backgroundColor: '#2563EB', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  newPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  cardMessage: { fontSize: 14.5, color: '#334155', lineHeight: 22 },

  emptyWrap: { alignItems: 'center' },
  emptyIconCircle: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: '#1E293B', marginBottom: 6, textAlign: 'center' },
  emptySub: { fontSize: 14, color: '#64748B', textAlign: 'center', lineHeight: 20 },
});
