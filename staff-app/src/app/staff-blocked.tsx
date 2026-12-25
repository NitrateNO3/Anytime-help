// People this staff member blocked in channels and stories, with Unblock.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Platform, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AppAlert } from '../components/AppAlert';
import ProfileAvatar from '../components/ProfileAvatar';
import { BlockedUser, fetchBlockedUsers, unblockUser } from '../services/moderation';

export default function StaffBlockedScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setUsers(await fetchBlockedUsers());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const unblock = async (user: BlockedUser) => {
    setBusyId(user._id);
    try {
      await unblockUser(user._id);
      setUsers(prev => prev.filter(u => u._id !== user._id));
    } catch {
      AppAlert.alert(
        t('moderation.failedTitle', { defaultValue: 'Could not complete' }),
        t('moderation.tryAgain', { defaultValue: 'Please check your internet and try again.' }),
      );
    } finally {
      setBusyId('');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/staff'))}
          style={styles.back}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('moderation.blockedUsers', { defaultValue: 'Blocked users' })}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator size="large" color="#1D4ED8" style={{ marginTop: 40 }} />
        ) : failed ? (
          <TouchableOpacity onPress={() => { setLoading(true); load(); }} style={styles.empty}>
            <Text style={styles.emptyText}>{t('moderation.loadFailed', { defaultValue: 'Could not load the list. Tap to try again.' })}</Text>
          </TouchableOpacity>
        ) : users.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={40} color="#94A3B8" />
            <Text style={styles.emptyText}>{t('moderation.noBlocked', { defaultValue: 'You have not blocked anyone.' })}</Text>
          </View>
        ) : users.map(u => (
          <View key={u._id} style={styles.row}>
            <ProfileAvatar
              uri={u.profile_pic || undefined}
              size={42}
              name={u.name}
              style={{ backgroundColor: '#E0E7FF' }}
              fallback={<Text style={styles.initial}>{(u.name || '?').charAt(0).toUpperCase()}</Text>}
            />
            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <Text style={styles.name} numberOfLines={1}>{u.name}</Text>
              <Text style={styles.role}>{u.role}</Text>
            </View>
            <TouchableOpacity style={styles.unblock} disabled={busyId === u._id} onPress={() => unblock(u)}>
              {busyId === u._id
                ? <ActivityIndicator size="small" color="#1D4ED8" />
                : <Text style={styles.unblockText}>{t('moderation.unblock', { defaultValue: 'Unblock' })}</Text>}
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#1D4ED8', paddingHorizontal: 20, paddingBottom: 14,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 24) : 20,
  },
  back: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  content: { padding: 16, paddingBottom: 60 },
  empty: { alignItems: 'center', paddingVertical: 48, gap: 10 },
  emptyText: { fontSize: 15, color: '#64748B', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, marginBottom: 10 },
  initial: { fontSize: 17, fontWeight: '800', color: '#3730A3' },
  name: { fontSize: 16, fontWeight: '700', color: '#111827' },
  role: { fontSize: 13, color: '#6B7280', marginTop: 2 },
  unblock: { minWidth: 88, alignItems: 'center', backgroundColor: '#DBEAFE', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  unblockText: { color: '#1D4ED8', fontWeight: '700', fontSize: 14 },
});
