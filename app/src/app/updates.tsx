// Updates page (bell icon) for Members, Residents and Staff: replies on
// complaints, newest first. Members also see the fee reminders the area admin
// sent them. Opening the page marks everything as seen, which clears the dot
// on the bell. Tapping a complaint reply opens that complaint.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, StatusBar, BackHandler } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';

const API_URL = 'https://api.anytimehelp.co.in/api';

type Update = {
  _id: string;
  kind: 'reminder' | 'complaint_reply';
  title: string;
  message: string;
  at: string;
  unread: boolean;
  from?: string;
  complaintId?: string;
  complaintTitle?: string;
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

type Role = 'Member' | 'Resident' | 'Staff';

const HOME: Record<Role, string> = { Member: '/member', Resident: '/resident', Staff: '/staff' };
const COMPLAINT_PAGE: Record<Role, string> = {
  Member: '/member-complaint-details',
  Resident: '/resident-complaint-details',
  Staff: '/task-details',
};

export default function Updates() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [updates, setUpdates] = useState<Update[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [role, setRole] = useState<Role>('Member');

  useEffect(() => {
    SecureStore.getItemAsync('userData').then((data) => {
      if (!data) return;
      try {
        const r = JSON.parse(data)?.role;
        if (r === 'Resident' || r === 'Staff' || r === 'Member') setRole(r);
      } catch (e) {
        console.log('Error reading user role:', e);
      }
    });
  }, []);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(HOME[role] as any);
  }, [router, role]);

  const load = useCallback(async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (!token) return;
      const headers = { 'x-auth-token': token };
      const res = await axios.get(`${API_URL}/updates`, { headers });
      setUpdates(res.data?.updates || []);
      setFailed(false);
      if (res.data?.unread > 0) {
        // Seen now: clears the dot on the bell
        axios.post(`${API_URL}/updates/read`, {}, { headers }).catch((e) => {
          console.log('Error marking updates seen:', e?.message);
        });
      }
    } catch (e: any) {
      console.log('Error loading updates:', e?.message);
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

  const renderItem = ({ item }: { item: Update }) => {
    const isReply = item.kind === 'complaint_reply';
    const body = (
      <>
        <View style={styles.cardTop}>
          <View style={[styles.iconCircle, isReply && styles.iconCircleReply]}>
            <Ionicons
              name={isReply ? 'chatbubble-ellipses-outline' : 'wallet-outline'}
              size={19}
              color={isReply ? '#059669' : '#2563EB'}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.dateText}>{formatWhen(item.at)}</Text>
          </View>
          {item.unread && (
            <View style={styles.newPill}>
              <Text style={styles.newPillText}>New</Text>
            </View>
          )}
        </View>
        {isReply && !!item.complaintTitle && (
          <Text style={styles.complaintTitle} numberOfLines={1}>{item.complaintTitle}</Text>
        )}
        {isReply && !!item.from && <Text style={styles.fromText}>{item.from}</Text>}
        <Text style={styles.cardMessage} numberOfLines={isReply ? 3 : undefined}>{item.message}</Text>
        {isReply && (
          <View style={styles.openRow}>
            <Text style={styles.openText}>View complaint</Text>
            <Ionicons name="chevron-forward" size={15} color="#2563EB" />
          </View>
        )}
      </>
    );

    if (isReply && item.complaintId) {
      return (
        <TouchableOpacity
          style={[styles.card, item.unread && styles.cardUnread]}
          activeOpacity={0.8}
          onPress={() => router.push(`${COMPLAINT_PAGE[role]}?id=${item.complaintId}` as any)}
        >
          {body}
        </TouchableOpacity>
      );
    }
    return <View style={[styles.card, item.unread && styles.cardUnread]}>{body}</View>;
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" />

      <View style={[styles.headerBar, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={goBack} style={styles.backButton} activeOpacity={0.7} hitSlop={12}>
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Updates</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#0F172A" />
        </View>
      ) : (
        <FlatList
          data={updates}
          keyExtractor={(r) => r._id}
          renderItem={renderItem}
          contentContainerStyle={updates.length ? styles.listContent : styles.emptyContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={['#0F172A']} />}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name={failed ? 'cloud-offline-outline' : 'notifications-outline'} size={32} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>{failed ? 'Could not load updates' : 'No updates yet'}</Text>
              <Text style={styles.emptySub}>
                {failed ? 'Please check your internet and pull down to try again.' : role === 'Member'
                  ? 'Replies on your complaints and reminders from your RWA committee will show here.'
                  : role === 'Staff'
                    ? 'New replies on your complaints will show here.'
                    : 'Replies on your complaints will show here.'}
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
  iconCircleReply: { backgroundColor: '#D1FAE5' },
  complaintTitle: { fontSize: 13.5, fontWeight: '600', color: '#475569', marginBottom: 4 },
  fromText: { fontSize: 12.5, fontWeight: '700', color: '#059669', marginBottom: 4 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 10 },
  openText: { fontSize: 13, fontWeight: '700', color: '#2563EB' },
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
