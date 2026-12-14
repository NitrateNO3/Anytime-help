// Profile: the official's details (managed by the Super Admin), their own
// profile photo (they can change or remove it here) and Log out.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { api, friendlyError } from '../../lib/api';
import { clearSession, getSavedProfile, saveProfile, type RepProfile } from '../../lib/session';
import { setOverdueBadge } from '../../lib/badge';
import { fullNumber } from '../../lib/format';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import { useAppAlert } from '../../components/AppAlert';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { confirm, toast } = useAppAlert();
  const [p, setP] = useState<RepProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);

  const load = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true);
    const saved = await getSavedProfile();
    if (saved) setP(saved);
    try {
      const res = await api.get<RepProfile>('/me');
      setP(res.data);
      saveProfile(res.data).catch(() => {});
    } catch {
      // Keep showing the saved profile; a 401 already signs out
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const applyProfile = (next: RepProfile) => {
    setP(next);
    saveProfile(next).catch(() => {});
  };

  const pickPhoto = async (from: 'library' | 'camera') => {
    setPhotoSheet(false);
    try {
      const perm = from === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast(from === 'camera' ? 'Please allow camera access in Settings.' : 'Please allow photo access in Settings.', 'info');
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, allowsEditing: true, aspect: [1, 1] };
      const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = !res.canceled ? res.assets?.[0] : null;
      if (!asset) return;

      setSavingPhoto(true);
      const type = asset.mimeType || 'image/jpeg';
      const ext = type.split('/')[1] || 'jpg';
      const form = new FormData();
      form.append('image', { uri: asset.uri, type, name: asset.fileName || `photo.${ext}` } as any);
      const up = await api.put<RepProfile>('/me/photo', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90000 });
      applyProfile(up.data);
      toast('Profile photo updated');
    } catch (err) {
      toast(friendlyError(err, 'Could not update the photo. Please try again.'), 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const removePhoto = async () => {
    setPhotoSheet(false);
    const ok = await confirm({ title: 'Remove photo?', message: 'This photo will be removed from your profile.', confirmText: 'Remove', danger: true });
    if (!ok) return;
    setSavingPhoto(true);
    try {
      const res = await api.delete<RepProfile>('/me/photo');
      applyProfile(res.data);
      toast('Profile photo removed');
    } catch (err) {
      toast(friendlyError(err, 'Could not remove the photo. Please try again.'), 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const logout = async () => {
    const ok = await confirm({ title: 'Log out?', message: 'You can sign in again with your mobile number and an OTP.', confirmText: 'Log out', danger: true });
    if (!ok) return;
    await clearSession();
    setOverdueBadge(0);
    router.replace('/login');
  };

  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = p ? [
    { icon: 'ribbon-outline', label: 'Designation', value: p.designation || '-' },
    { icon: 'map-outline', label: 'Ward', value: p.ward ? `Ward ${p.ward}` : '-' },
    { icon: 'business-outline', label: 'Areas', value: (p.areas || []).join(', ') || '-' },
    { icon: 'people-outline', label: 'Followers', value: fullNumber(p.followers_count || 0) },
  ] : [];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: TAB_BAR_SPACE + insets.bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={C.teal} colors={[C.teal]} />}
    >
      <Text style={styles.title}>Profile</Text>

      <View style={styles.head}>
        <Pressable
          onPress={() => p && !savingPhoto && setPhotoSheet(true)}
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
        >
          <Avatar uri={p?.photo} name={p?.name} size={88} />
          {savingPhoto ? (
            <View style={styles.photoBusy}><ActivityIndicator color="#FFFFFF" /></View>
          ) : null}
          <View style={styles.camBadge}><Ionicons name="camera" size={15} color="#FFFFFF" /></View>
        </Pressable>
        <Pressable onPress={() => p && !savingPhoto && setPhotoSheet(true)} hitSlop={8}>
          <Text style={styles.changePhoto}>{p?.photo ? 'Change photo' : 'Add photo'}</Text>
        </Pressable>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{p?.name || ' '}</Text>
          {p?.verified ? <Ionicons name="checkmark-circle" size={19} color={C.verified} /> : null}
        </View>
        {p?.bio ? <Text style={styles.bio}>{p.bio}</Text> : null}
      </View>

      <View style={styles.card}>
        {rows.map((r, i) => (
          <View key={r.label} style={[styles.row, i > 0 && styles.rowLine]}>
            <Ionicons name={r.icon} size={19} color={C.teal} />
            <Text style={styles.rowLabel}>{r.label}</Text>
            <Text style={styles.rowValue} numberOfLines={2}>{r.value}</Text>
          </View>
        ))}
      </View>

      <View style={styles.note}>
        <Ionicons name="information-circle-outline" size={18} color={C.muted} />
        <Text style={styles.noteText}>
          Your name, ward and areas are managed by the AnytimeHelp admin. To change them, please contact the admin.
        </Text>
      </View>

      <Pressable style={styles.logout} onPress={logout}>
        <Ionicons name="log-out-outline" size={19} color={C.red} />
        <Text style={styles.logoutText}>Log out</Text>
      </Pressable>

      <Modal visible={photoSheet} transparent animationType="fade" onRequestClose={() => setPhotoSheet(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setPhotoSheet(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
            <Text style={styles.sheetTitle}>Profile photo</Text>
            <Pressable style={styles.sheetRow} onPress={() => pickPhoto('camera')}>
              <Ionicons name="camera-outline" size={21} color={C.teal} />
              <Text style={styles.sheetText}>Take photo</Text>
            </Pressable>
            <Pressable style={styles.sheetRow} onPress={() => pickPhoto('library')}>
              <Ionicons name="image-outline" size={21} color={C.teal} />
              <Text style={styles.sheetText}>Choose from gallery</Text>
            </Pressable>
            {p?.has_own_photo ? (
              <Pressable style={styles.sheetRow} onPress={removePhoto}>
                <Ionicons name="trash-outline" size={21} color={C.red} />
                <Text style={[styles.sheetText, { color: C.red }]}>Remove photo</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.sheetCancel} onPress={() => setPhotoSheet(false)}>
              <Text style={styles.sheetCancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Text style={styles.version}>AnytimeHelp Representative · v{Constants.expoConfig?.version || '1.0.0'}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '800', color: C.ink, paddingHorizontal: 16 },
  head: { alignItems: 'center', marginTop: 18, paddingHorizontal: 24 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  name: { fontSize: 21, fontWeight: '800', color: C.ink },
  bio: { fontSize: 13.5, color: C.muted, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  card: {
    marginHorizontal: 16, marginTop: 22, backgroundColor: C.card, borderRadius: radius.card,
    borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, ...shadow,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: C.line },
  rowLabel: { fontSize: 14.5, color: C.ink2, fontWeight: '600', width: 96 },
  rowValue: { flex: 1, fontSize: 14.5, color: C.ink, textAlign: 'right', fontWeight: '600' },
  note: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: '#EAF0F0' },
  noteText: { flex: 1, fontSize: 12.5, color: C.muted, lineHeight: 18 },
  logout: {
    marginHorizontal: 16, marginTop: 22, height: 52, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FBD5D5',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  logoutText: { fontSize: 16, fontWeight: '700', color: C.red },
  camBadge: {
    position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: C.teal,
    borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  photoBusy: {
    position: 'absolute', left: 4, top: 4, width: 88, height: 88, borderRadius: 44,
    backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  changePhoto: { fontSize: 13.5, fontWeight: '700', color: C.teal, marginTop: 8 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 16, paddingHorizontal: 16 },
  sheetTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 6, textAlign: 'center' },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: C.line },
  sheetText: { fontSize: 15.5, fontWeight: '600', color: C.ink },
  sheetCancel: { marginTop: 12, height: 50, borderRadius: 14, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  sheetCancelText: { fontSize: 15.5, fontWeight: '700', color: C.ink2 },
  version: { textAlign: 'center', fontSize: 12, color: C.faint, marginTop: 18 },
});
