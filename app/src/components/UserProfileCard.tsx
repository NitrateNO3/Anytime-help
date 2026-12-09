// Small profile card shown when someone taps a person's photo or name
// (chat, community channels, channel admins).
//
// The server decides what is shown (GET /users/:id/card):
// - everyone: photo and name
// - admins, and members given the Residents permission, looking at a resident:
//   also the phone number and how many complaints they raised.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, TouchableOpacity, Linking } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProfileAvatar from './ProfileAvatar';

const API_URL = 'https://api.anytimehelp.co.in/api';

export interface ProfileCardTarget {
  // App user id: the server adds what the viewer may see. Leave out for
  // people who are not app users (directory contacts): only what is given here shows.
  id?: string;
  // Shown right away while the card loads
  name?: string;
  photo?: string | null;
  // A line under the name, e.g. role or designation
  subtitle?: string;
  // A number that is already public on that screen (directory)
  phone?: string;
}

interface CardData {
  name: string;
  profile_pic: string;
  details?: {
    phone_number: string;
    complaints: { total: number; pending: number; in_progress: number; done: number };
  };
}

// Cards already opened in this session: tapping the same person again opens
// instantly with everything filled in. Refreshed quietly in the background.
const cardCache = new Map<string, CardData>();

const initialsOf = (name: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

export default function UserProfileCard({ target, onClose }: { target: ProfileCardTarget | null; onClose: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<CardData | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);

  // No spinner: the card opens at once with the name and photo it was given
  // (or the saved copy); the extra details slot in when they arrive.
  useEffect(() => {
    setPhotoOpen(false);
    const id = target?.id;
    setData(id ? cardCache.get(id) || null : null);
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await SecureStore.getItemAsync('userToken');
        const res = await axios.get(`${API_URL}/users/${id}/card`, { headers: { 'x-auth-token': token || '' } });
        if (res.data) cardCache.set(id, res.data);
        if (!cancelled) setData(res.data);
      } catch (err) {
        // Keep showing the name / photo we already have
        console.log('Could not load profile card:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [target]);

  if (!target) return null;

  const name = data?.name || target.name || t('community.member', { defaultValue: 'Member' });
  const photo = data?.profile_pic || target.photo || '';
  const details = data?.details;
  const phone = details?.phone_number || target.phone || '';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose}>
        {/* Swallow taps on the card itself */}
        <Pressable style={[st.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]} onPress={() => {}}>
          <View style={st.handle} />

          {photoOpen && !!photo ? (
            <TouchableOpacity activeOpacity={0.9} onPress={() => setPhotoOpen(false)}>
              <Image source={{ uri: photo }} style={st.bigPhoto} contentFit="cover" cachePolicy="memory-disk" transition={0} />
            </TouchableOpacity>
          ) : (
            <View style={{ alignSelf: 'center' }}>
              <ProfileAvatar
                uri={photo || undefined}
                size={96}
                name={name}
                style={{ backgroundColor: '#E0E7FF' }}
                fallback={<Text style={st.initials}>{initialsOf(name)}</Text>}
                onPress={photo ? () => setPhotoOpen(true) : undefined}
              />
            </View>
          )}

          <Text style={st.name} numberOfLines={2}>{name}</Text>
          {!!target.subtitle && <Text style={st.subtitle} numberOfLines={2}>{target.subtitle}</Text>}

          {!!phone && (
            <TouchableOpacity
              style={st.row}
              activeOpacity={0.7}
              onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})}
            >
              <View style={st.rowIcon}><Ionicons name="call-outline" size={18} color="#2563EB" /></View>
              <View style={{ flex: 1 }}>
                <Text style={st.rowLabel}>{t('profileCard.phone', { defaultValue: 'Phone number' })}</Text>
                <Text style={st.rowValue}>{phone}</Text>
              </View>
              <Text style={st.callText}>{t('profileCard.call', { defaultValue: 'Call' })}</Text>
            </TouchableOpacity>
          )}

          {details ? (
            <>

              <View style={st.complaintsCard}>
                <View style={st.complaintsHead}>
                  <Ionicons name="document-text-outline" size={18} color="#0F172A" />
                  <Text style={st.complaintsTitle}>
                    {t('profileCard.complaints', { defaultValue: 'Complaints raised' })}
                  </Text>
                  <Text style={st.complaintsTotal}>{details.complaints.total}</Text>
                </View>
                <View style={st.statRow}>
                  <Stat label={t('profileCard.pending', { defaultValue: 'Pending' })} value={details.complaints.pending} color="#B45309" bg="#FEF3C7" />
                  <Stat label={t('profileCard.inProgress', { defaultValue: 'In progress' })} value={details.complaints.in_progress} color="#1D4ED8" bg="#DBEAFE" />
                  <Stat label={t('profileCard.done', { defaultValue: 'Done' })} value={details.complaints.done} color="#067A52" bg="#DCFCE7" />
                </View>
              </View>
            </>
          ) : null}

          <TouchableOpacity style={st.closeBtn} activeOpacity={0.8} onPress={onClose}>
            <Text style={st.closeText}>{t('profileCard.close', { defaultValue: 'Close' })}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Stat({ label, value, color, bg }: { label: string; value: number; color: string; bg: string }) {
  return (
    <View style={[st.stat, { backgroundColor: bg }]}>
      <Text style={[st.statValue, { color }]}>{value}</Text>
      <Text style={[st.statLabel, { color }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 20, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#E2E8F0', marginBottom: 18 },
  initials: { fontSize: 32, fontWeight: '800', color: '#3730A3' },
  bigPhoto: { width: '100%', aspectRatio: 1, borderRadius: 20, backgroundColor: '#E2E8F0' },
  name: { fontSize: 21, fontWeight: '800', color: '#0F172A', textAlign: 'center', marginTop: 14 },
  subtitle: { fontSize: 14, color: '#64748B', textAlign: 'center', marginTop: 3 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC', borderRadius: 16, padding: 12, marginTop: 18 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#DBEAFE', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowLabel: { fontSize: 12, color: '#64748B' },
  rowValue: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginTop: 1 },
  callText: { fontSize: 14, fontWeight: '700', color: '#2563EB' },
  complaintsCard: { backgroundColor: '#F8FAFC', borderRadius: 16, padding: 12, marginTop: 10 },
  complaintsHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  complaintsTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: '#0F172A', marginLeft: 8 },
  complaintsTotal: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  statRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  closeBtn: { marginTop: 18, height: 48, borderRadius: 24, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
});
