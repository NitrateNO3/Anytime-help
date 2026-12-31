import React, { useState, useEffect, useCallback } from 'react';
import { 
  View, Text, StyleSheet, StatusBar, KeyboardAvoidingView,
  ActivityIndicator, BackHandler 
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../components/ScreenHeader';
import { Button, Field, FormScroll } from '../components/partner/ui';
import { useKeyboardOpen } from '../utils/useKeyboardOpen';
import ProfilePhotoPicker from '../components/ProfilePhotoPicker';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';
import Toast from 'react-native-toast-message';
import { io } from 'socket.io-client';
import { socketAuth } from '../utils/socketAuth';
import { useTranslation } from 'react-i18next';

const API_URL = 'https://api.anytimehelp.co.in/api';
const SOCKET_URL = 'https://api.anytimehelp.co.in';

export default function StaffEditProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const { t } = useTranslation();
  
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [address, setAddress] = useState('');
  const [role, setRole] = useState('Staff');
  const [assignedCategories, setAssignedCategories] = useState<string[]>([]);
  const [phase, setPhase] = useState('');
  const [rawUserData, setRawUserData] = useState<any>(null);
  
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [token, setToken] = useState('');

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/staff-settings' as any);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        handleBack();
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [handleBack])
  );

  useEffect(() => {
    loadUserData();
    
    const socket = io(SOCKET_URL, { ...socketAuth, transports: ['websocket', 'polling'] });
    socket.on('user_updated', async (data: any) => {
      try {
        if (!data || !data.userId) return;
        const storedUser = await SecureStore.getItemAsync('userData');
        if (storedUser) {
          const parsed = JSON.parse(storedUser);
          if (parsed && (parsed._id === data.userId || parsed.id === data.userId)) {
            setTimeout(() => {
              loadUserData();
            }, 1500);
          }
        }
      } catch (err) {
        console.log('Error handling user_updated in staff-edit-profile:', err);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const loadUserData = async () => {
    try {
      const storedToken = await SecureStore.getItemAsync('userToken');
      const storedUser = await SecureStore.getItemAsync('userData');
      
      if (storedToken && storedUser) {
        setToken(storedToken);
        const parsed = JSON.parse(storedUser);
        setRawUserData(parsed);
        setName(parsed.name || '');
        setRole(parsed.role || 'Staff');
        setPhase(parsed.phase || '');
        
        const cleanPhone = String(parsed.phone_number || '').replace(/^\+91/, '').replace(/\D/g, '');
        setPhoneNumber(cleanPhone);
        setAddress(parsed.address || '');

        const cats = parsed.assigned_categories && parsed.assigned_categories.length > 0 
          ? parsed.assigned_categories 
          : (parsed.assigned_category ? [parsed.assigned_category] : []);
        setAssignedCategories(cats);

        // Fetch fresh user data from API
        try {
          const res = await axios.get(`${API_URL}/users/me`, {
            headers: { 'x-auth-token': storedToken }
          });
          
          if (res.data) {
            const u = res.data;
            setRawUserData(u);
            setName(u.name || '');
            setRole(u.role || 'Staff');
            setPhase(u.phase || '');
            
            const freshPhone = String(u.phone_number || '').replace(/^\+91/, '').replace(/\D/g, '');
            setPhoneNumber(freshPhone);
            setAddress(u.address || '');

            const freshCats = u.assigned_categories && u.assigned_categories.length > 0
              ? u.assigned_categories
              : (u.assigned_category ? [u.assigned_category] : []);
            setAssignedCategories(freshCats);

            await SecureStore.setItemAsync('userData', JSON.stringify(u));
          }
        } catch (apiErr) {
          console.log('Failed to fetch fresh user data, using cached:', apiErr);
        }
      }
    } catch (e) {
      console.log('Error loading staff profile:', e);
      Toast.show({ type: 'error', text1: 'Error', text2: 'Failed to load profile data' });
    } finally {
      setInitialLoading(false);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();

    if (!trimmedName) {
      Toast.show({ type: 'error', text1: 'Validation Error', text2: 'Name is required' });
      return;
    }

    setLoading(true);
    try {
      // ONLY name is editable; phone and address are locked
      const payload: any = {
        name: trimmedName
      };

      const res = await axios.put(`${API_URL}/users/me`, payload, {
        headers: { 'x-auth-token': token }
      });

      if (res.data && res.data.user) {
        // Update local storage
        const storedUser = await SecureStore.getItemAsync('userData');
        const parsed = storedUser ? JSON.parse(storedUser) : {};
        const updatedUser = { ...parsed, ...res.data.user };
        await SecureStore.setItemAsync('userData', JSON.stringify(updatedUser));

        Toast.show({ type: 'success', text1: 'Success', text2: 'Profile updated successfully' });
        handleBack();
      }
    } catch (e: any) {
      console.log('Update profile error:', e.response?.data || e.message);
      const errorMsg = e.response?.data?.message || 'Failed to update profile. Please check your internet connection.';
      Toast.show({ type: 'error', text1: 'Update Failed', text2: errorMsg });
    } finally {
      setLoading(false);
    }
  };

  if (initialLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1D4ED8" />
          <Text style={styles.loadingText}>Loading profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.safeArea}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScreenHeader title="Edit Profile" onBack={handleBack} />
        <FormScroll style={{ flex: 1 }} contentStyle={styles.scrollContent}>
          
          {/* Avatar & Role Badge */}
          <View style={styles.avatarContainer}>
            <ProfilePhotoPicker
              photoUrl={rawUserData?.profile_pic}
              size={84}
              name={name}
              fallbackIcon="construct"
              iconColor="#1D4ED8"
              backgroundColor="#EFF6FF"
              onChange={(url) => setRawUserData((u: any) => ({ ...(u || {}), profile_pic: url || undefined }))}
            />
            <View style={styles.roleBadge}>
              <Ionicons name="shield-checkmark" size={13} color="#1D4ED8" style={{ marginRight: 4 }} />
              <Text style={styles.roleBadgeText}>
                Maintenance Staff
              </Text>
            </View>
          </View>

          {/* Assigned Categories (Specialization) Card */}
          {assignedCategories.length > 0 && (
            <View style={styles.metaCard}>
              <View style={styles.metaCardHeader}>
                <Ionicons name="briefcase-outline" size={16} color="#1D4ED8" style={{ marginRight: 6 }} />
                <Text style={styles.metaCardTitle}>Assigned Department / Trade</Text>
              </View>
              <View style={styles.badgeRow}>
                {assignedCategories.map((cat, idx) => (
                  <View key={idx} style={styles.categoryBadge}>
                    <Ionicons name="hammer-outline" size={12} color="#1E40AF" style={{ marginRight: 4 }} />
                    <Text style={styles.categoryBadgeText}>{cat}</Text>
                  </View>
                ))}
              </View>
              {phase ? (
                <View style={styles.phaseRow}>
                  <Ionicons name="location-outline" size={13} color="#64748B" style={{ marginRight: 4 }} />
                  <Text style={styles.phaseText}>Zone: {phase}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Form Fields */}
          <View style={styles.formSection}>
            <Field
              label="Full name"
              icon="person-outline"
              value={name}
              onChangeText={setName}
              placeholder="Enter your full name"
              autoCapitalize="words"
              returnKeyType="done"
              style={{ marginBottom: 18 }}
            />

            {/* Phone Number */}
            <View style={styles.formGroup}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { marginBottom: 0 }]}>Phone Number</Text>
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={11} color="#64748B" />
                  <Text style={styles.lockedBadgeText}>Locked</Text>
                </View>
              </View>
              <View style={[styles.inputBox, styles.lockedInputBox]}>
                <Ionicons name="call-outline" size={20} color="#94A3B8" style={styles.inputIcon} />
                <Text style={[styles.prefixText, { color: '#64748B' }]}>+91</Text>
                <Text style={styles.lockedText}>{phoneNumber || '---'}</Text>
              </View>
            </View>

            {/* Address / Base Location */}
            <View style={styles.formGroup}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { marginBottom: 0 }]}>Address / Office Location</Text>
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={11} color="#64748B" />
                  <Text style={styles.lockedBadgeText}>Locked</Text>
                </View>
              </View>
              <View style={[styles.inputBox, styles.addressInputBox, styles.lockedInputBox]}>
                <Ionicons name="location-outline" size={20} color="#94A3B8" style={[styles.inputIcon, { marginTop: 1 }]} />
                <Text style={[styles.lockedText, { flex: 1, lineHeight: 20 }]}>{address || '---'}</Text>
              </View>
            </View>

            <View style={styles.noticeBox}>
              <Ionicons name="lock-closed-outline" size={15} color="#64748B" style={{ marginRight: 6 }} />
              <Text style={styles.noticeText}>
                Only your name can be changed here. To update other details, please contact your admin.
              </Text>
            </View>
          </View>

        </FormScroll>

        <View style={[styles.footer, { paddingBottom: keyboardOpen ? 12 : Math.max(insets.bottom, 12) }]}>
          <Button label="Save changes" busy={loading} onPress={handleSave} />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: { padding: 16, paddingBottom: 28 },
  footer: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E6EAF1' },
  safeArea: { 
    flex: 1, 
    backgroundColor: '#F4F6FA' 
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748B',
    fontWeight: '500'
  },
  avatarContainer: { 
    alignItems: 'center', 
    marginBottom: 20 
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#BFDBFE'
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8'
  },

  metaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1
  },
  metaCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  metaCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE'
  },
  categoryBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E40AF'
  },
  phaseText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500'
  },
  phaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4
  },

  formSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2
  },
  formGroup: { 
    marginBottom: 18 
  },
  label: { 
    fontSize: 13, 
    fontWeight: '600', 
    color: '#334155', 
    marginBottom: 8 
  },
  inputBox: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    backgroundColor: '#F8FAFC', 
    borderWidth: 1, 
    borderColor: '#CBD5E1', 
    borderRadius: 12, 
    height: 52, 
    paddingHorizontal: 14 
  },
  addressInputBox: {
    height: 'auto', 
    minHeight: 80, 
    paddingVertical: 10, 
    alignItems: 'flex-start'
  },
  inputIcon: { 
    marginRight: 10 
  },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  lockedBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  lockedBadgeText: { fontSize: 11, fontWeight: '600', color: '#64748B', marginLeft: 4 },
  lockedInputBox: { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' },
  lockedText: { fontSize: 15, color: '#64748B', fontWeight: '600' },
  noticeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F5F9', padding: 10, borderRadius: 10 },
  noticeText: { flex: 1, fontSize: 12.5, color: '#64748B', lineHeight: 17 },
  prefixText: { 
    fontSize: 15, 
    color: '#0F172A', 
    marginRight: 6, 
    fontWeight: '600' 
  },
});
