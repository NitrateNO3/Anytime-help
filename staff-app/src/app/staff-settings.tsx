import React, { ReactNode, useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, BackHandler } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';
import { socketAuth } from '../utils/socketAuth';

import { getNextLanguage, getLanguageDisplayName } from '../utils/localization';
import ScreenHeader from '../components/ScreenHeader';
import { Card, IconName, IconTile, P } from '../components/partner/ui';
import DeleteAccountModal from '../components/DeleteAccountModal';
import ProfilePhotoPicker from '../components/ProfilePhotoPicker';
import { fetchStaffAreas, StaffArea } from '../utils/staffArea';

const API_URL = 'https://api.anytimehelp.co.in';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string>('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [staffAreas, setStaffAreas] = useState<StaffArea[]>([]);

  // Areas this staff works in (asked fresh, so it also works for older logins)
  useFocusEffect(
    useCallback(() => {
      fetchStaffAreas().then(r => setStaffAreas(r.areas)).catch(() => {});
    }, [])
  );

  const toggleLanguage = async () => {
    const newLang = getNextLanguage(i18n.language);
    await i18n.changeLanguage(newLang);
    await AsyncStorage.setItem('user-language', newLang);
  };

  useFocusEffect(
    useCallback(() => {
      loadUser();

      const onBackPress = () => {
        router.replace('/staff');
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [])
  );

  const loadUser = async () => {
    try {
      const userData = await SecureStore.getItemAsync('userData');
      const storedToken = await SecureStore.getItemAsync('userToken');
      if (userData) setUser(JSON.parse(userData));
      if (storedToken) setToken(storedToken);
    } catch (e) {
      console.log('Error loading user in staff-settings:', e);
    }
  };

  useEffect(() => {
    const socket = io(API_URL, { ...socketAuth, transports: ['websocket', 'polling'] });
    socket.on('user_updated', async (data: any) => {
      try {
        if (!data || !data.userId) return;
        const stored = await SecureStore.getItemAsync('userData');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && (parsed._id === data.userId || parsed.id === data.userId)) {
            // Add a tiny delay to allow index.tsx to update secure store first
            setTimeout(() => {
              loadUser();
            }, 1500);
          }
        }
      } catch (err) {
        console.log('Error handling user_updated in staff-settings:', err);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const handleLogout = async () => {
    try {
      const userData = await SecureStore.getItemAsync('userData');
      if (userData) {
        const parsed = JSON.parse(userData);
        await fetch('https://api.anytimehelp.co.in/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: parsed.id })
        });
      }
    } catch (e) {
      console.error('Error logging out from server', e);
    }
    // Stop this account's push notifications on this phone
    await import('../services/pushNotifications').then(m => m.clearPushTokenOnBackend()).catch(() => {});
    await SecureStore.deleteItemAsync('userToken');
    await SecureStore.deleteItemAsync('userData');
    router.replace('/' as any);
  };

  const currentArea = staffAreas.find((a) => a.account_id === String(user?.id || user?._id));

  const openTutorial = async () => {
    await SecureStore.deleteItemAsync('hasViewedStaffTour');
    router.push('/staff');
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t('settings.settingsTitle') || 'Settings'} onBack={() => router.replace('/staff')} />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
        {/* Profile */}
        <TouchableOpacity activeOpacity={0.85} accessibilityRole="button" onPress={() => router.push('/staff-edit-profile' as any)}>
          <Card style={styles.profile}>
            <ProfilePhotoPicker
              photoUrl={user?.profile_pic}
              name={user?.name}
              iconColor="#1D4ED8"
              onChange={(url) => setUser((u: any) => (u ? { ...u, profile_pic: url || undefined } : u))}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{user?.name || 'Staff Member'}</Text>
              <Text style={styles.phone} numberOfLines={1}>{user?.phone_number || 'Update your profile'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={P.faint} />
          </Card>
        </TouchableOpacity>

        {/* Work area: only for staff added in more than one area */}
        {staffAreas.length > 1 && (
          <Group title="Work area">
            <Row
              icon="swap-horizontal-outline"
              label="Switch area"
              sub={`${currentArea?.area_name || 'Current area'} · ${staffAreas.length} areas`}
              onPress={() => router.push('/staff-select-area' as any)}
            />
          </Group>
        )}

        <Group title={t('settings.preferences') || 'Preferences'}>
          <Row
            icon="language-outline"
            label={t('settings.language') || 'Language'}
            sub={getLanguageDisplayName(i18n.language)}
            onPress={toggleLanguage}
            right={<Text style={styles.change}>{t('settings.change') || 'Change'}</Text>}
          />
        </Group>

        <Group title="Support & About">
          <Row icon="play-circle-outline" label="App Tutorial" onPress={openTutorial} />
          <Row line icon="help-buoy-outline" label="Help & Support" onPress={() => router.push('/staff-support' as any)} />
          <Row line icon="shield-checkmark-outline" label="Privacy Policy" onPress={() => router.push('/staff-privacy' as any)} />
          <Row line icon="information-circle-outline" label="About Us" onPress={() => router.push('/staff-about' as any)} />
        </Group>

        <Group title={t('settings.account') || 'Account'}>
          <Row icon="ban-outline" label={t('moderation.blockedUsers', { defaultValue: 'Blocked users' })} onPress={() => router.push('/staff-blocked' as any)} />
          <Row line danger icon="log-out-outline" label={t('settings.logout') || 'Logout'} onPress={handleLogout} />
          <Row line danger icon="trash-outline" label={t('settings.deleteAccount') || 'Delete Account'} onPress={() => setShowDeleteModal(true)} />
        </Group>
      </ScrollView>

      {/* Delete Account Confirmation Modal */}
      <DeleteAccountModal
        visible={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        userName={user?.name}
        userId={user?._id || user?.id}
        token={token}
      />
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.groupTitle}>{title}</Text>
      <Card style={styles.group}>{children}</Card>
    </View>
  );
}

function Row({ icon, label, sub, onPress, right, danger, line }: {
  icon: IconName;
  label: string;
  sub?: string;
  onPress: () => void;
  right?: ReactNode;
  danger?: boolean;
  line?: boolean; // divider above the row
}) {
  return (
    <TouchableOpacity activeOpacity={0.7} accessibilityRole="button" onPress={onPress} style={[styles.row, line && styles.rowLine]}>
      <IconTile icon={icon} size={38} color={danger ? P.danger : P.primary} bg={danger ? P.dangerSoft : P.primarySoft} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, danger && { color: P.danger }]}>{label}</Text>
        {!!sub && <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>}
      </View>
      {right ?? (!danger && <Ionicons name="chevron-forward" size={18} color={P.faint} />)}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.bg },
  content: { padding: 16, gap: 20 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { fontSize: 18, fontWeight: '800', color: P.ink },
  phone: { fontSize: 13.5, color: P.muted, marginTop: 2 },
  groupTitle: { fontSize: 13, fontWeight: '700', color: P.muted, marginBottom: 8, marginLeft: 4 },
  group: { paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 60, paddingVertical: 10 },
  rowLine: { borderTopWidth: 1, borderTopColor: P.line },
  rowLabel: { fontSize: 15.5, fontWeight: '600', color: P.ink },
  rowSub: { fontSize: 13, color: P.muted, marginTop: 1 },
  change: { fontSize: 13.5, fontWeight: '700', color: P.primary, backgroundColor: P.primarySoft, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 16, overflow: 'hidden' },
});
