// Profile: who you are (name, designation, ward, corporation), your ward
// (areas, RWAs, residents on the app), your office team (people who can sign
// in for you), settings (profile photo, cover photo, office hours, help) and
// Log out. Name, ward, areas, corporation and RWAs are set by the Super Admin.
// Someone on the office team sees the same page, without the controls.
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { api, friendlyError } from '../../lib/api';
import { clearSession, getSavedProfile, saveProfile, type RepProfile, type TeamMember } from '../../lib/session';
import { setOverdueBadge } from '../../lib/badge';
import { fullNumber } from '../../lib/format';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import { useAppAlert } from '../../components/AppAlert';
import { usePictureEditor } from '../../components/PictureSheet';

const ACCESS_LABEL: Record<TeamMember['access'], string> = {
  assistant: 'Personal assistant · can post and reply for you',
  office: 'Office · can view complaints only',
};

const HOURS_PRESETS = ['Mon-Sat, 10-1', 'Mon-Fri, 10-5', 'Mon-Sat, 10-1 and 5-7', 'Sunday, 11-1'];

const SUPPORT_WHATSAPP = '918882004800';
const SUPPORT_EMAIL = 'support@anytimehelp.com';

// "Municipal Corporation of Gurugram" -> "MCG"
const shortBody = (name?: string) =>
  String(name || '').split(/\s+/).filter(w => w && !/^(of|the|and|&)$/i.test(w)).map(w => w[0].toUpperCase()).join('');

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

type Sheet = null | 'hours' | 'team' | 'help';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast, confirm } = useAppAlert();
  const [p, setP] = useState<RepProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState('');
  const [member, setMember] = useState({ name: '', phone: '', access: 'office' as TeamMember['access'] });
  const pics = usePictureEditor((next) => { setP(next); saveProfile(next).catch(() => {}); }, p);
  const avatarRef = useRef<React.ComponentRef<typeof View>>(null);

  const isOwner = !p?.role || p.role === 'owner';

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

  const logout = async () => {
    const ok = await confirm({ title: 'Log out?', message: 'You can sign in again with your mobile number and an OTP.', confirmText: 'Log out', danger: true });
    if (!ok) return;
    await clearSession();
    setOverdueBadge(0);
    router.replace('/login');
  };

  const saveHours = async () => {
    setSaving(true);
    try {
      const res = await api.put<RepProfile>('/me/office-hours', { office_hours: hours.trim() });
      applyProfile(res.data);
      setSheet(null);
      toast('Office hours saved');
    } catch (err) {
      toast(friendlyError(err, 'Could not save. Please try again.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const addMember = async () => {
    setSaving(true);
    try {
      const res = await api.post<RepProfile>('/me/team', { ...member, name: member.name.trim() });
      applyProfile(res.data);
      setSheet(null);
      toast(`${member.name.trim()} can now sign in with their mobile number`);
    } catch (err) {
      toast(friendlyError(err, 'Could not add. Please try again.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeMember = async (m: TeamMember) => {
    const ok = await confirm({
      title: `Remove ${m.name}?`,
      message: 'They will be signed out of the app at once.',
      confirmText: 'Remove',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.delete<RepProfile>(`/me/team/${m._id}`);
      applyProfile(res.data);
      toast(`${m.name} removed`);
    } catch (err) {
      toast(friendlyError(err, 'Could not remove. Please try again.'), 'error');
    }
  };

  const body = shortBody(p?.organisation);
  const rwas = p?.rwas || [];
  const wardRows = [
    { label: 'Ward', value: p?.ward ? [p.ward, body].filter(Boolean).join(' · ') : '-' },
    { label: 'Areas', value: (p?.areas || []).join(', ') || '-' },
    { label: 'RWAs linked', value: rwas.length ? (rwas.length > 1 ? `${rwas[0]} + ${rwas.length - 1} more` : rwas[0]) : '-' },
    { label: 'Residents on app', value: fullNumber(p?.residents || 0) },
  ];
  const subtitle = [p?.designation, p?.ward ? `Ward ${p.ward}` : ''].filter(Boolean).join(', ');
  const team = p?.office_team || [];

  const settings: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; onPress: () => void }[] = [
    ...(isOwner ? [
      { icon: 'person-outline' as const, label: 'Profile photo', value: 'Change', onPress: () => pics.open('photo') },
      { icon: 'image-outline' as const, label: 'Cover photo', value: 'Change', onPress: () => pics.open('cover') },
      { icon: 'time-outline' as const, label: 'Office hours', value: p?.office_hours || 'Add', onPress: () => { setHours(p?.office_hours || ''); setSheet('hours'); } },
    ] : [
      { icon: 'time-outline' as const, label: 'Office hours', value: p?.office_hours || '-', onPress: () => {} },
    ]),
    { icon: 'help-circle-outline', label: 'Help & support', onPress: () => setSheet('help') },
  ];

  const memberOk = member.name.trim().length > 0 && /^[6-9]\d{9}$/.test(member.phone);

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={C.teal} colors={[C.teal]} />}
      >
        <Text style={styles.title}>Profile</Text>

        {!isOwner && p ? (
          <View style={styles.staffNote}>
            <Ionicons name="people-outline" size={17} color={C.teal} />
            <Text style={styles.staffText}>
              Signed in as {p.signed_in_as} ({p.role === 'assistant' ? 'personal assistant' : 'office'}) for {p.name}.
            </Text>
          </View>
        ) : null}

        <View style={styles.idCard}>
          <Pressable onPress={() => p && pics.view('photo', avatarRef.current, 4)} accessibilityRole="button" accessibilityLabel="View profile photo">
            <View ref={avatarRef} collapsable={false}><Avatar uri={p?.photo} name={p?.name} size={64} /></View>
            {pics.busy === 'photo' ? <View style={styles.photoBusy}><ActivityIndicator color="#FFFFFF" /></View> : null}
          </Pressable>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={styles.name} numberOfLines={1}>{p?.name || ' '}</Text>
              {p?.verified ? <Ionicons name="checkmark-circle" size={18} color={C.verified} /> : null}
            </View>
            {subtitle ? <Text style={styles.idLine}>{subtitle}</Text> : null}
            {p?.organisation ? <Text style={styles.idMuted}>{p.organisation}</Text> : null}
          </View>
        </View>

        <Text style={styles.section}>Ward</Text>
        <View style={styles.card}>
          {wardRows.map((r, i) => (
            <View key={r.label} style={[styles.row, i > 0 && styles.rowLine]}>
              <Text style={styles.rowLabel}>{r.label}</Text>
              <Text style={styles.rowValue} numberOfLines={2}>{r.value}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.section}>Office team</Text>
        <View style={styles.card}>
          {team.length === 0 ? (
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: C.muted }]}>Nobody added yet</Text>
            </View>
          ) : team.map((m, i) => (
            <Pressable
              key={m._id}
              style={[styles.row, i > 0 && styles.rowLine]}
              onPress={isOwner ? () => removeMember(m) : undefined}
              disabled={!isOwner}
            >
              <View style={styles.initials}><Text style={styles.initialsText}>{initials(m.name)}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberName}>{m.name}</Text>
                <Text style={styles.memberRole}>{ACCESS_LABEL[m.access]}</Text>
              </View>
              {isOwner ? <Ionicons name="close" size={17} color={C.faint} /> : null}
            </Pressable>
          ))}
          {isOwner ? (
            <Pressable
              style={[styles.row, styles.rowLine]}
              onPress={() => { setMember({ name: '', phone: '', access: 'office' }); setSheet('team'); }}
            >
              <View style={styles.addCircle}><Ionicons name="add" size={17} color={C.teal} /></View>
              <Text style={styles.addText}>Add office staff</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.section}>Settings</Text>
        <View style={styles.card}>
          {settings.map((s, i) => (
            <Pressable key={s.label} style={[styles.row, i > 0 && styles.rowLine]} onPress={s.onPress}>
              <Ionicons name={s.icon} size={19} color={C.ink2} />
              <Text style={[styles.rowLabel, { flex: 1 }]}>{s.label}</Text>
              {s.value ? <Text style={styles.setValue} numberOfLines={1}>{s.value}</Text> : null}
              <Ionicons name="chevron-forward" size={16} color={C.faint} />
            </Pressable>
          ))}
        </View>

        <Pressable style={styles.logout} onPress={logout}>
          <Ionicons name="log-out-outline" size={19} color={C.red} />
          <Text style={styles.logoutText}>Log out</Text>
        </Pressable>

        <Text style={styles.version}>AnytimeHelp Public Representatives · Version {Constants.expoConfig?.version || '1.0.0'}</Text>
      </ScrollView>

      {pics.sheet}

      {/* Office hours / Add office staff / Help */}
      <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <Pressable style={styles.backdrop} onPress={() => setSheet(null)} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.handle} />
            {sheet === 'hours' ? (
              <>
                <Text style={styles.sheetTitle}>Office hours</Text>
                <Text style={styles.sheetSub}>Residents see this on your page.</Text>
                <TextInput
                  style={styles.input}
                  value={hours}
                  onChangeText={setHours}
                  placeholder="e.g. Mon-Sat, 10-1"
                  placeholderTextColor={C.faint}
                  maxLength={60}
                />
                <View style={styles.presets}>
                  {HOURS_PRESETS.map(h => (
                    <Pressable key={h} onPress={() => setHours(h)} style={[styles.chip, hours === h && styles.chipOn]}>
                      <Text style={[styles.chipText, hours === h && { color: '#FFFFFF' }]}>{h}</Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable style={[styles.button, saving && { opacity: 0.5 }]} disabled={saving} onPress={saveHours}>
                  {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Save</Text>}
                </Pressable>
              </>
            ) : sheet === 'team' ? (
              <>
                <Text style={styles.sheetTitle}>Add office staff</Text>
                <Text style={styles.sheetSub}>They sign in to this app with their own mobile number and an OTP.</Text>
                <TextInput
                  style={styles.input}
                  value={member.name}
                  onChangeText={v => setMember(m => ({ ...m, name: v }))}
                  placeholder="Name"
                  placeholderTextColor={C.faint}
                  maxLength={60}
                />
                <TextInput
                  style={[styles.input, { marginTop: 10 }]}
                  value={member.phone}
                  onChangeText={v => setMember(m => ({ ...m, phone: v.replace(/\D/g, '').slice(-10) }))}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={C.faint}
                  keyboardType="phone-pad"
                  maxLength={14}
                />
                <Text style={styles.label}>What can they do?</Text>
                {(['assistant', 'office'] as const).map(a => (
                  <Pressable key={a} onPress={() => setMember(m => ({ ...m, access: a }))} style={[styles.access, member.access === a && styles.accessOn]}>
                    <Ionicons name={member.access === a ? 'radio-button-on' : 'radio-button-off'} size={20} color={member.access === a ? C.teal : C.faint} />
                    <Text style={styles.accessText}>{ACCESS_LABEL[a]}</Text>
                  </Pressable>
                ))}
                <Pressable style={[styles.button, (!memberOk || saving) && { opacity: 0.5 }]} disabled={!memberOk || saving} onPress={addMember}>
                  {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Add</Text>}
                </Pressable>
              </>
            ) : sheet === 'help' ? (
              <>
                <Text style={styles.sheetTitle}>Help & support</Text>
                <Text style={styles.sheetSub}>The AnytimeHelp team is happy to help.</Text>
                <Pressable
                  style={styles.helpRow}
                  onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent('Hi, I need help with the Public Representative app.')}`).catch(() => toast('Could not open WhatsApp.', 'error'))}
                >
                  <Ionicons name="logo-whatsapp" size={21} color="#16A34A" />
                  <Text style={styles.helpText}>Chat on WhatsApp</Text>
                  <Ionicons name="chevron-forward" size={16} color={C.faint} />
                </Pressable>
                <Pressable
                  style={[styles.helpRow, styles.rowLine]}
                  onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => toast('Could not open email.', 'error'))}
                >
                  <Ionicons name="mail-outline" size={21} color={C.teal} />
                  <Text style={styles.helpText}>{SUPPORT_EMAIL}</Text>
                  <Ionicons name="chevron-forward" size={16} color={C.faint} />
                </Pressable>
                <Text style={[styles.sheetSub, { marginTop: 14 }]}>
                  To change your name, ward, areas, corporation or RWAs, please contact the admin.
                </Text>
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '800', color: C.ink, paddingHorizontal: 16 },
  staffNote: {
    flexDirection: 'row', gap: 8, alignItems: 'center', marginHorizontal: 16, marginTop: 12, padding: 12,
    borderRadius: 12, backgroundColor: C.tealSoft,
  },
  staffText: { flex: 1, fontSize: 13, color: C.teal, fontWeight: '600', lineHeight: 18 },
  idCard: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 14, padding: 14,
    backgroundColor: C.card, borderRadius: radius.card, borderWidth: 1, borderColor: C.line, ...shadow,
  },
  photoBusy: {
    position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 40,
    backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  name: { fontSize: 19, fontWeight: '800', color: C.ink, flexShrink: 1 },
  idLine: { fontSize: 13.5, color: C.ink2, marginTop: 2 },
  idMuted: { fontSize: 12.5, color: C.muted, marginTop: 2 },
  section: { fontSize: 13.5, fontWeight: '700', color: C.muted, marginHorizontal: 18, marginTop: 20, marginBottom: 8 },
  card: {
    marginHorizontal: 16, backgroundColor: C.card, borderRadius: radius.card,
    borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, ...shadow,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, minHeight: 50 },
  rowLine: { borderTopWidth: 1, borderTopColor: C.line },
  rowLabel: { fontSize: 14.5, color: C.ink2, fontWeight: '600' },
  rowValue: { flex: 1, fontSize: 14, color: C.muted, textAlign: 'right' },
  initials: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EEF2F2', alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 12.5, fontWeight: '800', color: C.ink2 },
  memberName: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  memberRole: { fontSize: 12, color: C.muted, marginTop: 1 },
  addCircle: {
    width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  addText: { fontSize: 14.5, fontWeight: '700', color: C.teal },
  setValue: { fontSize: 13.5, color: C.muted, maxWidth: 150 },
  logout: {
    marginHorizontal: 16, marginTop: 22, height: 52, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FBD5D5',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  logoutText: { fontSize: 16, fontWeight: '700', color: C.red },
  version: { textAlign: 'center', fontSize: 12, color: C.faint, marginTop: 18 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 14 },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: C.ink },
  sheetSub: { fontSize: 13.5, color: C.muted, marginTop: 4, marginBottom: 14, lineHeight: 19 },
  input: {
    height: 50, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFA',
    paddingHorizontal: 14, fontSize: 15.5, color: C.ink,
  },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFA' },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { fontSize: 13, fontWeight: '600', color: C.ink2 },
  label: { fontSize: 13.5, fontWeight: '700', color: C.ink2, marginTop: 16, marginBottom: 8 },
  access: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12,
    borderWidth: 1, borderColor: C.line, marginBottom: 8,
  },
  accessOn: { borderColor: C.tealLine, backgroundColor: C.tealSoft },
  accessText: { flex: 1, fontSize: 13.5, color: C.ink, fontWeight: '600' },
  button: { marginTop: 16, height: 52, borderRadius: 14, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  helpRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  helpText: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink },
});
