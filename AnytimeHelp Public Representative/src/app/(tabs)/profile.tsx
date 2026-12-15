// Profile: background (cover) picture and profile photo, both changeable by the
// official; the details managed by the Super Admin; Log out.
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Constants from 'expo-constants';
import { api } from '../../lib/api';
import { clearSession, getSavedProfile, saveProfile, type RepProfile } from '../../lib/session';
import { setOverdueBadge } from '../../lib/badge';
import { fullNumber } from '../../lib/format';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import { useAppAlert } from '../../components/AppAlert';
import { COVER_DEFAULT, COVER_SCRIM, CoverEditButton, usePictureEditor } from '../../components/PictureSheet';

const AVATAR = 96;

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { confirm } = useAppAlert();
  const [p, setP] = useState<RepProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const pics = usePictureEditor(setP, p);
  const coverRef = useRef<React.ComponentRef<typeof View>>(null);
  const avatarRef = useRef<React.ComponentRef<typeof View>>(null);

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
      contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#FFFFFF" colors={[C.teal]} />}
    >
      {/* Cover */}
      <View ref={coverRef} collapsable={false} style={[styles.cover, { height: insets.top + 150 }]}>
        {p?.cover_photo ? (
          <Image source={{ uri: p.cover_photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        ) : (
          <LinearGradient colors={COVER_DEFAULT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        )}
        <LinearGradient colors={COVER_SCRIM} style={StyleSheet.absoluteFill} />
        <Pressable style={StyleSheet.absoluteFill} onPress={() => pics.view('cover', coverRef.current)} accessibilityLabel="View background picture" />
        {pics.busy === 'cover' ? <View style={styles.coverBusy}><ActivityIndicator color="#FFFFFF" /></View> : null}
        <View style={[styles.coverBar, { paddingTop: insets.top + 10 }]}>
          <Text style={styles.title}>Profile</Text>
          {p ? <CoverEditButton onPress={() => pics.open('cover')} /> : null}
        </View>
      </View>

      <View style={styles.head}>
        <Pressable onPress={() => p && pics.view('photo', avatarRef.current, 4)} accessibilityRole="button" accessibilityLabel="View profile photo">
          <View ref={avatarRef} collapsable={false}><Avatar uri={p?.photo} name={p?.name} size={AVATAR} /></View>
          {pics.busy === 'photo' ? (
            <View style={styles.photoBusy}><ActivityIndicator color="#FFFFFF" /></View>
          ) : null}
          <Pressable style={styles.camBadge} onPress={() => p && pics.open('photo')} hitSlop={8} accessibilityLabel="Change profile photo">
            <Ionicons name="camera" size={15} color="#FFFFFF" />
          </Pressable>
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
          Tap your photo or the background to see it. Use the camera button or Edit cover to change them. Your name, ward and areas are managed by the AnytimeHelp admin. To change them, please contact the admin.
        </Text>
      </View>

      <Pressable style={styles.logout} onPress={logout}>
        <Ionicons name="log-out-outline" size={19} color={C.red} />
        <Text style={styles.logoutText}>Log out</Text>
      </Pressable>

      <Text style={styles.version}>AnytimeHelp Representative · v{Constants.expoConfig?.version || '1.0.0'}</Text>

      {pics.sheet}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cover: { overflow: 'hidden', backgroundColor: C.teal },
  coverBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  coverBusy: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,23,42,0.35)' },
  title: { fontSize: 26, fontWeight: '800', color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 4 },
  head: { alignItems: 'center', marginTop: -(AVATAR / 2 + 4), paddingHorizontal: 24 },
  camBadge: {
    position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: C.teal,
    borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  photoBusy: {
    position: 'absolute', left: 4, top: 4, width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2,
    backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center',
  },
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
  version: { textAlign: 'center', fontSize: 12, color: C.faint, marginTop: 18 },
});
