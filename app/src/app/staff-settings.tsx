import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, StatusBar, ScrollView, BackHandler } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';
import { socketAuth } from '../utils/socketAuth';

import { getNextLanguage, getLanguageDisplayName } from '../utils/localization';
import DeleteAccountModal from '../components/DeleteAccountModal';
import ProfilePhotoPicker from '../components/ProfilePhotoPicker';
import { fetchStaffAreas, StaffArea } from '../utils/staffArea';
import { fetchWorkspaces } from '../components/partner/api';

const API_URL = 'https://api.anytimehelp.co.in';

export default function SettingsScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string>('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [staffAreas, setStaffAreas] = useState<StaffArea[]>([]);
  const [partnerNames, setPartnerNames] = useState('');

  // Areas this staff works in (asked fresh, so it also works for older logins)
  useFocusEffect(
    useCallback(() => {
      fetchStaffAreas().then(r => setStaffAreas(r.areas)).catch(() => {});
      fetchWorkspaces().then(list => setPartnerNames(list.map(w => w.name).join(', '))).catch(() => {});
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ? StatusBar.currentHeight + 8 : 24) : 20, paddingBottom: 14, paddingHorizontal: 20, backgroundColor: '#1D4ED8', zIndex: 1, elevation: 4 }}>
        <TouchableOpacity 
          onPress={() => router.replace('/staff')} 
          style={{ width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '700', color: '#FFFFFF' }}>{t('settings.settingsTitle') || 'Settings'}</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 120, paddingTop: 20, paddingHorizontal: 16 }} showsVerticalScrollIndicator={false}>
      
        {/* Profile Card */}
        <TouchableOpacity style={styles.profileCard} onPress={() => router.push('/staff-edit-profile' as any)}>
          <View style={{ marginRight: 16 }}>
            <ProfilePhotoPicker
              photoUrl={user?.profile_pic}
              name={user?.name}
              iconColor="#1D4ED8"
              onChange={(url) => setUser((u: any) => (u ? { ...u, profile_pic: url || undefined } : u))}
            />
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{user?.name || 'Staff Member'}</Text>
            <Text style={styles.profileEmail}>{user?.phone_number || 'Update your profile'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#9CA3AF" />
        </TouchableOpacity>

        {/* Work area: only for staff added in more than one area */}
        {staffAreas.length > 1 && (
          <View style={styles.settingsGroup}>
            <Text style={styles.groupTitle}>WORK AREA</Text>
            <View style={styles.cardGroup}>
              <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => router.push('/staff-select-area' as any)}>
                <View style={styles.settingRowLeft}>
                  <View style={[styles.iconContainer, { backgroundColor: '#DBEAFE' }]}>
                    <Ionicons name="swap-horizontal-outline" size={20} color="#1D4ED8" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingText}>Switch area</Text>
                    <Text style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }} numberOfLines={1}>
                      {(staffAreas.find(a => a.account_id === String(user?.id || user?._id)) || {} as any).area_name || 'Current area'} · {staffAreas.length} areas
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Only for staff who also work for a partner hospital / shop */}
        {!!partnerNames && (
          <View style={styles.settingsGroup}>
            <Text style={styles.groupTitle}>WORKSPACE</Text>
            <View style={styles.cardGroup}>
              <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => router.push('/partner/workspaces' as any)}>
                <View style={styles.settingRowLeft}>
                  <View style={[styles.iconContainer, { backgroundColor: '#DCFCE7' }]}>
                    <Ionicons name="storefront-outline" size={20} color="#15803D" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingText}>Switch workspace</Text>
                    <Text style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }} numberOfLines={1}>{partnerNames}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Preferences */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>{t('settings.preferences') || 'PREFERENCES'}</Text>
          <View style={styles.cardGroup}>
            <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#E0E7FF' }]}>
                  <Ionicons name="language-outline" size={20} color="#4338CA" />
                </View>
                <Text style={styles.settingText}>{t('settings.language') || 'Language'}: {getLanguageDisplayName(i18n.language)}</Text>
              </View>
              <TouchableOpacity onPress={toggleLanguage} style={styles.changeBtn}>
                <Text style={styles.changeBtnText}>{t('settings.change') || 'Change'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Support & About */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>SUPPORT & ABOUT</Text>
          <View style={styles.cardGroup}>
            <TouchableOpacity style={styles.settingRow} onPress={async () => {
              await SecureStore.deleteItemAsync('hasViewedStaffTour');
              router.push('/staff');
            }}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#F3F4F6' }]}>
                  <Ionicons name="play-circle-outline" size={20} color="#4B5563" />
                </View>
                <Text style={styles.settingText}>App Tutorial</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.settingRow} onPress={() => router.push('/staff-privacy' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#F3F4F6' }]}>
                  <Ionicons name="shield-checkmark-outline" size={20} color="#4B5563" />
                </View>
                <Text style={styles.settingText}>Privacy Policy</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.settingRow} onPress={() => router.push('/staff-about' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#F3F4F6' }]}>
                  <Ionicons name="information-circle-outline" size={20} color="#4B5563" />
                </View>
                <Text style={styles.settingText}>About Us</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => router.push('/staff-support' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#FEF3C7' }]}>
                  <Ionicons name="help-buoy-outline" size={20} color="#D97706" />
                </View>
                <Text style={styles.settingText}>Help & Support</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Account */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>{t('settings.account') || 'ACCOUNT'}</Text>
          <View style={styles.cardGroup}>
            <TouchableOpacity style={styles.settingRow} onPress={handleLogout}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#FEE2E2' }]}>
                  <Ionicons name="log-out-outline" size={20} color="#DC2626" />
                </View>
                <Text style={[styles.settingText, { color: '#DC2626', fontWeight: '600' }]}>{t('settings.logout') || 'Logout'}</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => setShowDeleteModal(true)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#FEE2E2' }]}>
                  <Ionicons name="trash-outline" size={20} color="#DC2626" />
                </View>
                <Text style={[styles.settingText, { color: '#DC2626', fontWeight: '600' }]}>{t('settings.deleteAccount') || 'Delete Account'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {/* Delete Account Confirmation Modal */}
      <DeleteAccountModal
        visible={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        userName={user?.name}
        userId={user?._id || user?.id}
        token={token}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F3F4F6' },
  profileCard: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#FFFFFF', 
    padding: 20, 
    borderRadius: 20, 
    marginBottom: 24,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2
  },
  avatarBox: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  profileInfo: { flex: 1 },
  profileName: { fontSize: 20, fontWeight: '700', color: '#111827', marginBottom: 4 },
  profileEmail: { fontSize: 14, color: '#6B7280' },
  settingsGroup: { marginBottom: 24 },
  groupTitle: { fontSize: 13, fontWeight: '700', color: '#6B7280', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, marginLeft: 16 },
  cardGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1
  },
  settingRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingVertical: 16, 
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  settingRowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 12 },
  iconContainer: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  settingText: { fontSize: 16, fontWeight: '500', color: '#1F2937', flex: 1 }, 
  changeBtn: { backgroundColor: '#1D4ED8', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  changeBtnText: { color: 'white', fontWeight: '600', fontSize: 13 }
});
