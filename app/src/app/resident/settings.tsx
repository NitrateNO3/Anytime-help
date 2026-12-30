import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar, ScrollView, BackHandler, TextInput, ActivityIndicator } from 'react-native';
import { AppAlert } from '../../components/AppAlert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import axios from 'axios';
import { io } from 'socket.io-client';
import { socketAuth } from '../../utils/socketAuth';

import { getNextLanguage, getLanguageDisplayName } from '../../utils/localization';
import DeleteAccountModal from '../../components/DeleteAccountModal';
import ProfilePhotoPicker from '../../components/ProfilePhotoPicker';

import { useTabBarSpace } from '../../components/GlassTabBar';
const API_URL = 'https://api.anytimehelp.co.in';
const RELATIONS = ['Spouse', 'Father', 'Mother', 'Son', 'Daughter', 'Brother', 'Sister', 'Other'];
// Profile accent (card, buttons)
const ACCENT = '#1D4ED8';
const ACCENT_SOFT = '#EFF6FF';

const initialsOf = (name?: string) =>
  (name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

// '+919876543210' -> '+91 98765 43210'
const formatPhone = (phone?: string) => {
  const d = String(phone || '').replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : (phone || '');
};

// 'D-142, Block D · Sushant Lok' from the saved profile, else the full address
const addressLine = (u: any, area: string) => {
  if (!u) return '';
  const home = [u.house_no, u.block ? `Block ${u.block}` : ''].filter(Boolean).join(', ');
  const main = home || (u.address || '').replace(/^House\/Flat:\s*/i, '');
  return [main, area].filter(Boolean).join(' · ');
};

export default function SettingsScreen() {
  // Room under the content for the floating tab bar (follows the phone's navigation bar)
  const tabBarSpace = useTabBarSpace();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState<string>('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  
  // Family Management State
  const [familyMembers, setFamilyMembers] = useState<any[]>([]);
  const [loadingFamily, setLoadingFamily] = useState(false);

  // Add Family Member Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addRelation, setAddRelation] = useState('Spouse');
  const [addCustomRelation, setAddCustomRelation] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Edit Family Member Modal State
  const [editingFamily, setEditingFamily] = useState<any>(null);
  const [editName, setEditName] = useState('');
  const [editRelation, setEditRelation] = useState('Spouse');
  const [editCustomRelation, setEditCustomRelation] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [submittingEdit, setSubmittingEdit] = useState(false);

  // Area name for the profile card address line
  const [areaName, setAreaName] = useState('');
  useEffect(() => {
    axios.get(`${API_URL}/api/areas/current`).then(res => setAreaName(res.data?.name || '')).catch(() => {});
  }, []);

  const openAddFamily = () => {
    setAddName('');
    setAddRelation('Spouse');
    setAddCustomRelation('');
    setAddPhone('');
    setShowAddModal(true);
  };

  const toggleLanguage = async () => {
    const newLang = getNextLanguage(i18n.language);
    await i18n.changeLanguage(newLang);
    await AsyncStorage.setItem('user-language', newLang);
  };

  useFocusEffect(
    useCallback(() => {
      loadUser();

      const onBackPress = () => {
        router.replace('/resident');
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => sub.remove();
    }, [])
  );

  const loadUser = async () => {
    const userData = await SecureStore.getItemAsync('userData');
    const storedToken = await SecureStore.getItemAsync('userToken');
    if (userData) setUser(JSON.parse(userData));
    if (storedToken) {
      setToken(storedToken);
      fetchFamilyMembers(storedToken);
    }
  };

  useEffect(() => {
    const socket = io(API_URL, { ...socketAuth, transports: ['websocket', 'polling'] });
    socket.on('user_updated', async (data: any) => {
      const stored = await SecureStore.getItemAsync('userData');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed._id === data.userId || parsed.id === data.userId) {
          setTimeout(() => {
            loadUser();
          }, 1500);
        }
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const fetchFamilyMembers = async (authToken: string) => {
    try {
      setLoadingFamily(true);
      const res = await fetch(`${API_URL}/api/users/profile/family`, {
        headers: { 'x-auth-token': authToken }
      });
      const text = await res.text();
      let data: any = [];
      try {
        data = JSON.parse(text);
      } catch (err) {}
      if (res.ok && data) {
        setFamilyMembers(Array.isArray(data) ? data : (data.family_members || []));
      }
    } catch (e) {
      console.log('Failed to fetch family members', e);
    } finally {
      setLoadingFamily(false);
    }
  };

  const handleAddFamilyMember = async () => {
    if (!addName.trim()) {
      Toast.show({ type: 'error', text1: 'Name Required', text2: 'Please enter the family member full name' });
      return;
    }
    const finalRelation = addRelation === 'Other' ? addCustomRelation.trim() : addRelation;
    if (!finalRelation) {
      Toast.show({ type: 'error', text1: 'Relation Required', text2: 'Please specify the relation' });
      return;
    }
    const cleanPhone = addPhone.replace(/^\+91/, '').trim();
    if (cleanPhone.length !== 10) {
      Toast.show({ type: 'error', text1: 'Invalid Phone', text2: 'Please enter a valid 10-digit mobile number' });
      return;
    }

    const userPhone = (user?.phone_number || '').replace(/^\+91/, '').trim();
    if (userPhone && userPhone === cleanPhone) {
      Toast.show({ type: 'error', text1: 'Invalid Phone', text2: 'Cannot add your own number as a family member' });
      return;
    }

    const duplicate = familyMembers.some(m => (m.phone_number || '').replace(/^\+91/, '').trim() === cleanPhone);
    if (duplicate) {
      Toast.show({ type: 'error', text1: 'Already Added', text2: 'This mobile number is already in your family members' });
      return;
    }

    setSubmittingAdd(true);
    try {
      const newMember = {
        name: addName.trim(),
        relation: finalRelation,
        phone_number: `+91${cleanPhone}`
      };
      const updatedMembers = [...familyMembers, newMember];

      const res = await fetch(`${API_URL}/api/users/profile/family`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        body: JSON.stringify({ family_members: updatedMembers })
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch (err) {}

      if (res.ok) {
        setFamilyMembers(data?.family_members || updatedMembers);
        setShowAddModal(false);
        setAddName('');
        setAddRelation('Spouse');
        setAddCustomRelation('');
        setAddPhone('');
        Toast.show({ type: 'success', text1: 'Member Added', text2: 'Family member added successfully!' });
      } else {
        Toast.show({ type: 'error', text1: 'Failed to Add', text2: data?.message || 'Could not add family member' });
      }
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Error', text2: e.message || 'Network error, please try again' });
    } finally {
      setSubmittingAdd(false);
    }
  };

  const saveFamilyMember = async () => {
    if (!editingFamily) return;
    if (!editName.trim()) {
      Toast.show({ type: 'error', text1: 'Name Required', text2: 'Please enter the family member name' });
      return;
    }
    const finalRelation = editRelation === 'Other' ? editCustomRelation.trim() : editRelation;
    if (!finalRelation) {
      Toast.show({ type: 'error', text1: 'Relation Required', text2: 'Please specify the relation' });
      return;
    }
    const cleanPhone = editPhone.replace(/^\+91/, '').trim();
    if (cleanPhone.length !== 10) {
      Toast.show({ type: 'error', text1: 'Invalid Phone', text2: 'Please enter a valid 10-digit mobile number' });
      return;
    }

    setSubmittingEdit(true);
    try {
      const formattedPhone = `+91${cleanPhone}`;
      const updatedMembers = familyMembers.map(m =>
        (m._id && m._id === editingFamily._id) || (m.phone_number && m.phone_number === editingFamily.phone_number)
          ? { ...m, name: editName.trim(), relation: finalRelation, phone_number: formattedPhone }
          : m
      );

      const res = await fetch(`${API_URL}/api/users/profile/family`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        body: JSON.stringify({ family_members: updatedMembers })
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch (err) {}

      if (res.ok) {
        setFamilyMembers(data?.family_members || updatedMembers);
        setEditingFamily(null);
        Toast.show({ type: 'success', text1: 'Updated', text2: 'Family member updated successfully!' });
      } else {
        Toast.show({ type: 'error', text1: 'Update Failed', text2: data?.message || 'Could not update family member' });
      }
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Error', text2: e.message || 'Network error' });
    } finally {
      setSubmittingEdit(false);
    }
  };

  const confirmRemoveFamilyMember = (member: any) => {
    AppAlert.alert(
      'Remove Family Member',
      `Are you sure you want to remove ${member.name}? They will no longer be able to log in to this household account.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Remove', 
          style: 'destructive', 
          onPress: () => removeFamilyMember(member._id || member.phone_number) 
        }
      ]
    );
  };

  const removeFamilyMember = async (memberId: string) => {
    try {
      const updatedMembers = familyMembers.filter(m => m._id !== memberId && m.phone_number !== memberId);
      const res = await fetch(`${API_URL}/api/users/profile/family`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        body: JSON.stringify({ family_members: updatedMembers })
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch (err) {}

      if (res.ok) {
        setFamilyMembers(data?.family_members || updatedMembers);
        Toast.show({ type: 'success', text1: 'Removed', text2: 'Family member removed successfully' });
      } else {
        Toast.show({ type: 'error', text1: 'Error', text2: data?.message || 'Failed to remove member' });
      }
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Error', text2: e.message || 'Failed to remove member' });
    }
  };

  const handleLogout = async () => {
    try {
      const userData = await SecureStore.getItemAsync('userData');
      if (userData) {
        const parsed = JSON.parse(userData);
        await fetch('https://api.anytimehelp.co.in/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: parsed._id || parsed.id })
        });
      }
    } catch (e) {
      console.error('Error logging out from server', e);
    }
    // Stop this account's push notifications on this phone
    await import('../../services/pushNotifications').then(m => m.clearPushTokenOnBackend()).catch(() => {});
    await SecureStore.deleteItemAsync('userToken');
    await SecureStore.deleteItemAsync('userData');
    router.replace('/' as any);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />

      {/* Profile title (the screen is a tab, so no back bar) */}
      <ScrollView contentContainerStyle={{ paddingBottom: tabBarSpace + 10, paddingTop: 12, paddingHorizontal: 16 }} showsVerticalScrollIndicator={false}>
        <Text style={styles.screenTitle}>{t('settings.profileTitle', { defaultValue: 'Profile' })}</Text>

        {/* Profile Card */}
        <TouchableOpacity style={[styles.profileCard, { backgroundColor: ACCENT }]} activeOpacity={0.9} onPress={() => router.push('/resident/edit-profile' as any)}>
          {/* Soft decorative rings */}
          <View pointerEvents="none" style={[styles.profileRing, { width: 220, height: 220, borderRadius: 110, right: -70, top: -90 }]} />
          <View pointerEvents="none" style={[styles.profileRing, { width: 150, height: 150, borderRadius: 75, right: -30, bottom: -80 }]} />
          <View style={{ marginRight: 14 }}>
            <ProfilePhotoPicker
              photoUrl={user?.profile_pic}
              name={user?.name}
              size={62}
              iconColor={ACCENT}
              backgroundColor="#FFFFFF"
              onChange={(url) => setUser((u: any) => (u ? { ...u, profile_pic: url || undefined } : u))}
            />
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName} numberOfLines={1}>{user?.name || 'Resident'}</Text>
            {!!user?.phone_number && <Text style={styles.profilePhone} numberOfLines={1}>{formatPhone(user.phone_number)}</Text>}
            <Text style={styles.profileAddress} numberOfLines={1}>{addressLine(user, areaName) || 'Update your profile'}</Text>
          </View>
          <View style={styles.profileChevron}>
            <Ionicons name="chevron-forward" size={18} color="#FFFFFF" />
          </View>
        </TouchableOpacity>

        {/* Bookings at local businesses */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>{t('settings.bookings', { defaultValue: 'BOOKINGS' })}</Text>
          <View style={styles.cardGroup}>
            <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => router.push('/my-bookings' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: ACCENT_SOFT }]}>
                  <Ionicons name="calendar-outline" size={19} color={ACCENT} />
                </View>
                <Text style={styles.settingText}>{t('settings.myBookings', { defaultValue: 'My bookings' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Preferences */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>{t('settings.preferences') || 'PREFERENCES'}</Text>
          <View style={styles.cardGroup}>
            <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#EEF2FF' }]}>
                  <Ionicons name="language-outline" size={19} color="#4338CA" />
                </View>
                <Text style={styles.settingText}>{t('settings.language') || 'Language'}: {getLanguageDisplayName(i18n.language)}</Text>
              </View>
              <TouchableOpacity onPress={toggleLanguage} style={[styles.changeBtn, { backgroundColor: ACCENT }]} activeOpacity={0.8}>
                <Text style={styles.changeBtnText}>{t('settings.change') || 'Change'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Account Sharing (Family) */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>
            {t('settings.accountSharingFamily', { defaultValue: 'ACCOUNT SHARING (FAMILY)' })}
          </Text>

          <View style={styles.cardGroup}>
            {loadingFamily ? (
              <View style={{ padding: 24, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={ACCENT} />
                <Text style={{ marginTop: 8, color: '#64748B', fontSize: 13 }}>Loading family members...</Text>
              </View>
            ) : familyMembers.length === 0 ? (
              <View style={{ padding: 18, alignItems: 'center' }}>
                <Text style={styles.emptyTitle}>No family members added</Text>
                <Text style={styles.emptySub}>
                  Family members log in with their own phone number and manage household requests.
                </Text>
                <TouchableOpacity onPress={openAddFamily} style={styles.dashedAddBtn} activeOpacity={0.75}>
                  <Ionicons name="person-add-outline" size={17} color={ACCENT} style={{ marginRight: 8 }} />
                  <Text style={[styles.dashedAddText, { color: ACCENT }]}>Add family member</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {familyMembers.map((member, index) => (
                  <View key={member._id || index} style={styles.settingRow}>
                    <View style={[styles.familyAvatar, { backgroundColor: ACCENT_SOFT }]}>
                      <Text style={[styles.familyInitials, { color: ACCENT }]}>{initialsOf(member.name)}</Text>
                    </View>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: '#0F172A' }}>{member.name}</Text>
                        <View style={styles.relationBadge}>
                          <Text style={styles.relationBadgeText}>{member.relation || 'Family'}</Text>
                        </View>
                      </View>
                      <Text style={{ fontSize: 13, color: '#64748B', marginTop: 3 }}>{formatPhone(member.phone_number)}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        setEditingFamily(member);
                        setEditName(member.name || '');
                        const isStandard = RELATIONS.includes(member.relation);
                        setEditRelation(isStandard ? member.relation : 'Other');
                        setEditCustomRelation(isStandard ? '' : (member.relation || ''));
                        setEditPhone((member.phone_number || '').replace('+91', '').trim());
                      }}
                      style={styles.actionIconBtn}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="pencil" size={17} color="#3B82F6" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => confirmRemoveFamilyMember(member)}
                      style={[styles.actionIconBtn, { marginLeft: 8 }]}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="trash-outline" size={17} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                ))}

                <View style={{ padding: 14 }}>
                  <TouchableOpacity onPress={openAddFamily} style={styles.dashedAddBtn} activeOpacity={0.75}>
                    <Ionicons name="person-add-outline" size={17} color={ACCENT} style={{ marginRight: 8 }} />
                    <Text style={[styles.dashedAddText, { color: ACCENT }]}>Add family member</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>

        {/* Support & About */}
        <View style={styles.settingsGroup}>
          <Text style={styles.groupTitle}>{t('settings.supportAndAbout', { defaultValue: 'SUPPORT & ABOUT' })}</Text>
          <View style={styles.cardGroup}>
            <TouchableOpacity style={styles.settingRow} onPress={async () => {
              await SecureStore.deleteItemAsync('hasViewedResidentTour');
              router.push({ pathname: '/resident', params: { startTour: Date.now().toString() } } as any);
            }}>
              <View style={styles.settingRowLeft}>
                <View style={styles.iconOutline}>
                  <Ionicons name="play-circle-outline" size={19} color="#334155" />
                </View>
                <Text style={styles.settingText}>{t('settings.appTutorial', { defaultValue: 'App tutorial' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.settingRow} onPress={() => router.push('/resident/privacy' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={styles.iconOutline}>
                  <Ionicons name="shield-checkmark-outline" size={19} color="#334155" />
                </View>
                <Text style={styles.settingText}>{t('settings.privacyPolicy', { defaultValue: 'Privacy policy' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.settingRow} onPress={() => router.push('/resident/support' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={styles.iconOutline}>
                  <Ionicons name="help-circle-outline" size={19} color="#334155" />
                </View>
                <Text style={styles.settingText}>{t('settings.helpSupport', { defaultValue: 'Help & support' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => router.push('/resident/about' as any)}>
              <View style={styles.settingRowLeft}>
                <View style={styles.iconOutline}>
                  <Ionicons name="information-circle-outline" size={19} color="#334155" />
                </View>
                <Text style={styles.settingText}>{t('settings.aboutUs', { defaultValue: 'About us' })}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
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
                  <Ionicons name="log-out-outline" size={19} color="#DC2626" />
                </View>
                <Text style={[styles.settingText, { color: '#DC2626', fontWeight: '600' }]}>{t('settings.logout') || 'Logout'}</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={() => setShowDeleteModal(true)}>
              <View style={styles.settingRowLeft}>
                <View style={[styles.iconContainer, { backgroundColor: '#FEE2E2' }]}>
                  <Ionicons name="trash-outline" size={19} color="#DC2626" />
                </View>
                <Text style={[styles.settingText, { color: '#DC2626', fontWeight: '600' }]}>{t('settings.deleteAccount') || 'Delete Account'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {/* Add Family Member Modal */}
      {showAddModal && (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                  <Ionicons name="person-add" size={18} color="#2563EB" />
                </View>
                <Text style={styles.modalTitle}>Add Family Member</Text>
              </View>
              <TouchableOpacity onPress={() => setShowAddModal(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              They will be able to log in with this phone number to access services for your house.
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
              {/* Full Name */}
              <Text style={styles.fieldLabel}>Full Name</Text>
              <View style={styles.inputBox}>
                <Ionicons name="person-outline" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Priya Sharma"
                  placeholderTextColor="#94A3B8"
                  value={addName}
                  onChangeText={setAddName}
                />
              </View>

              {/* Relation */}
              <Text style={styles.fieldLabel}>Relation</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {RELATIONS.map(rel => (
                  <TouchableOpacity
                    key={rel}
                    onPress={() => setAddRelation(rel)}
                    style={[styles.relationChip, addRelation === rel && styles.relationChipActive]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.relationChipText, addRelation === rel && styles.relationChipTextActive]}>{rel}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {addRelation === 'Other' && (
                <View style={[styles.inputBox, { marginBottom: 14 }]}>
                  <Ionicons name="people-outline" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Specify Relation (e.g. Cousin, Grandparent)"
                    placeholderTextColor="#94A3B8"
                    value={addCustomRelation}
                    onChangeText={setAddCustomRelation}
                  />
                </View>
              )}

              {/* Phone Number */}
              <Text style={styles.fieldLabel}>Phone Number</Text>
              <View style={styles.inputBox}>
                <Ionicons name="call-outline" size={18} color="#94A3B8" style={{ marginRight: 6 }} />
                <Text style={{ fontSize: 15, color: '#1E293B', fontWeight: '600', marginRight: 6 }}>+91</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="10-digit mobile number"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={10}
                  value={addPhone}
                  onChangeText={setAddPhone}
                />
              </View>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setShowAddModal(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAddFamilyMember} style={styles.submitBtn} disabled={submittingAdd}>
                {submittingAdd ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Add Member</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Edit Family Member Modal */}
      {editingFamily && (
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                  <Ionicons name="pencil" size={18} color="#2563EB" />
                </View>
                <Text style={styles.modalTitle}>Edit Family Member</Text>
              </View>
              <TouchableOpacity onPress={() => setEditingFamily(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 380 }}>
              {/* Full Name */}
              <Text style={styles.fieldLabel}>Full Name</Text>
              <View style={styles.inputBox}>
                <Ionicons name="person-outline" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.textInput}
                  placeholder="Name"
                  placeholderTextColor="#94A3B8"
                  value={editName}
                  onChangeText={setEditName}
                />
              </View>

              {/* Relation */}
              <Text style={styles.fieldLabel}>Relation</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {RELATIONS.map(rel => (
                  <TouchableOpacity
                    key={rel}
                    onPress={() => setEditRelation(rel)}
                    style={[styles.relationChip, editRelation === rel && styles.relationChipActive]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.relationChipText, editRelation === rel && styles.relationChipTextActive]}>{rel}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {editRelation === 'Other' && (
                <View style={[styles.inputBox, { marginBottom: 14 }]}>
                  <Ionicons name="people-outline" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.textInput}
                    placeholder="Specify Relation"
                    placeholderTextColor="#94A3B8"
                    value={editCustomRelation}
                    onChangeText={setEditCustomRelation}
                  />
                </View>
              )}

              {/* Phone Number */}
              <Text style={styles.fieldLabel}>Phone Number</Text>
              <View style={styles.inputBox}>
                <Ionicons name="call-outline" size={18} color="#94A3B8" style={{ marginRight: 6 }} />
                <Text style={{ fontSize: 15, color: '#1E293B', fontWeight: '600', marginRight: 6 }}>+91</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="10-digit mobile number"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={10}
                  value={editPhone}
                  onChangeText={setEditPhone}
                />
              </View>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setEditingFamily(null)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveFamilyMember} style={styles.submitBtn} disabled={submittingEdit}>
                {submittingEdit ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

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
  safeArea: { flex: 1, backgroundColor: '#F4F6FA' },
  screenTitle: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5, marginBottom: 16, marginLeft: 2 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 22,
    marginBottom: 22,
    overflow: 'hidden',
    shadowColor: '#1D4ED8', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 16, elevation: 5
  },
  profileRing: { position: 'absolute', borderWidth: 22, borderColor: 'rgba(255,255,255,0.07)' },
  profileInfo: { flex: 1, paddingRight: 8 },
  profileName: { fontSize: 19, fontWeight: '800', color: '#FFFFFF', marginBottom: 3 },
  profilePhone: { fontSize: 13, color: 'rgba(255,255,255,0.9)', fontWeight: '600', marginBottom: 2 },
  profileAddress: { fontSize: 12, color: 'rgba(255,255,255,0.78)' },
  profileChevron: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  settingsGroup: { marginBottom: 22 },
  groupTitle: { fontSize: 12, fontWeight: '700', color: '#64748B', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, marginLeft: 4 },
  cardGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#EEF2F7'
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  settingRowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 12 },
  iconContainer: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  iconOutline: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: '#CBD5E1', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  settingText: { fontSize: 15, fontWeight: '600', color: '#0F172A', flex: 1 },
  changeBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  changeBtnText: { color: 'white', fontWeight: '700', fontSize: 13 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginBottom: 4 },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center', lineHeight: 18, marginBottom: 14, paddingHorizontal: 8 },
  dashedAddBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#BFDBFE',
    backgroundColor: '#F5F8FF'
  },
  dashedAddText: { fontSize: 14, fontWeight: '700' },
  familyInitials: { fontSize: 13, fontWeight: '800' },
  familyAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14
  },
  relationBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#DBEAFE'
  },
  relationBadgeText: {
    color: '#2563EB',
    fontSize: 11,
    fontWeight: '600'
  },
  actionIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    justifyContent: 'center',
    alignItems: 'center'
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
    padding: 16
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A'
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 16,
    lineHeight: 18
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
    backgroundColor: '#F8FAFC',
    marginBottom: 14
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: '#0F172A'
  },
  relationChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  relationChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB'
  },
  relationChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569'
  },
  relationChipTextActive: {
    color: '#FFFFFF'
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9'
  },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8
  },
  cancelBtnText: {
    color: '#64748B',
    fontWeight: '600',
    fontSize: 14
  },
  submitBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
    minWidth: 110,
    alignItems: 'center',
    justifyContent: 'center'
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14
  }
});
