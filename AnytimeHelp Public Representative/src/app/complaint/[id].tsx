// One complaint: ID and "Category · Area" on top, the resident's photo,
// "What's happened so far" (filed, replies, escalation, resolved, oldest first),
// a box to message the resident, and at the bottom either Escalate (open) or
// the green "Resolved" bar.
// The message shows in the complaint thread as "<Official> · <Designation>";
// phone numbers are never shown either way.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { dateTime, firstName, timeAgo } from '../../lib/format';
import { canAct, getSavedProfile, type RepProfile } from '../../lib/session';
import type { ComplaintDetails, ComplaintItem, ComplaintReply } from '../../lib/types';
import EscalateSheet from '../../components/EscalateSheet';
import { useAppAlert } from '../../components/AppAlert';

// Colours of the Complaints design
const BG = '#F3F5F8';
const INK = '#0F172A';
const TEXT = '#334155';
const GREY = '#94A3B8';
const TEAL = '#0F5B52';
const soft = {
  shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1,
};

const ROLE_LABEL: Record<string, string> = {
  Admin: 'Society admin', Staff: 'Staff', Member: 'RWA member', Resident: 'Resident',
};

// Dark block behind the photo (and its icon when there is no photo), by category
const PHOTO_LOOK: { match: RegExp; bg: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { match: /sewage|drain|sewer|water/i, bg: '#173B52', icon: 'rainy-outline' },
  { match: /electric|power/i, bg: '#353D4A', icon: 'flash-outline' },
  { match: /street\s*light|light/i, bg: '#3A3424', icon: 'bulb-outline' },
  { match: /road|pothole|footpath/i, bg: '#4A2F22', icon: 'construct-outline' },
  { match: /garbage|waste|trash|sweep|clean/i, bg: '#243F2E', icon: 'trash-outline' },
  { match: /tree|horti|park/i, bg: '#203E2A', icon: 'leaf-outline' },
];
const photoLook = (category?: string) =>
  PHOTO_LOOK.find(l => l.match.test(category || '')) || { bg: '#2B3442', icon: 'image-outline' as const };

// Recent things read better as "Just now" / "20m ago"
const when = (iso: string) => (Date.now() - new Date(iso).getTime() < 60 * 60 * 1000 ? timeAgo(iso) : dateTime(iso));

type Step = {
  key: string;
  at: string;
  dot: string;
  title: string;
  titleColor?: string;
  text?: string;
  reply?: ComplaintReply;
  voice?: { url: string; seconds: number | null };
};

export default function ComplaintDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const [c, setC] = useState<ComplaintDetails | null>(null);
  const [me, setMe] = useState<RepProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [escalating, setEscalating] = useState<ComplaintItem | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => { getSavedProfile().then(setMe); }, []);

  const load = useCallback(async () => {
    try {
      const res = await api.get<ComplaintDetails>(`/complaints/${id}`);
      setC(res.data);
      setFailed(false);
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        setFailed(true);
        toast(friendlyError(err, 'Could not open this complaint.'), 'error');
      }
    }
  }, [id, toast]);

  useEffect(() => { load(); }, [load]);

  const openLink = (url: string) => Linking.openURL(url).catch(() => toast('Could not open this file.', 'error'));

  const open = c ? c.status === 'PENDING' || c.status === 'IN_PROGRESS' : false;
  const allowed = canAct(me);
  const resident = firstName(c?.filed_by) || 'resident';
  const signature = [me?.name, me?.designation].filter(Boolean).join(' · ');

  const steps = useMemo<Step[]>(() => {
    if (!c) return [];
    const out: Step[] = [{
      key: 'filed',
      at: c.created_at,
      dot: '#94A3B8',
      title: `Filed by ${c.filed_by || 'a resident'}`,
      text: c.description || c.title,
      voice: c.voice_note ? { url: c.voice_note, seconds: c.voice_duration } : undefined,
    }];
    for (const r of c.replies) {
      const official = r.role === 'Official';
      out.push({
        key: r._id,
        at: r.created_at,
        dot: official ? TEAL : r.role === 'Resident' || r.role === 'Member' ? '#94A3B8' : '#2563EB',
        title: r.mine
          ? `You messaged ${resident}`
          : official ? r.name : `${r.name}${ROLE_LABEL[r.role] ? ` · ${ROLE_LABEL[r.role]}` : ''}`,
        text: r.text,
        reply: r,
      });
    }
    if (c.rep_escalation) {
      out.push({
        key: 'escalated',
        at: c.rep_escalation.at,
        dot: '#F08A2C',
        title: `Escalated to ${c.rep_escalation.department}`,
        titleColor: '#C2410C',
        text: c.rep_escalation.note || (c.rep_escalation.by_name ? `By ${c.rep_escalation.by_name}.` : ''),
      });
    }
    if (!open && c.resolved_at) {
      out.push({
        key: 'resolved',
        at: c.resolved_at,
        dot: '#22C55E',
        title: c.resolved_by_name ? `Resolved by ${c.resolved_by_name}` : 'Resolved',
        titleColor: '#16A34A',
        text: c.has_after_photo ? 'After-work photo uploaded with location.' : undefined,
      });
    }
    return out.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  }, [c, open, resident]);

  const send = async () => {
    const text = message.trim();
    if (!text || !c) return;
    setSending(true);
    try {
      const res = await api.post<ComplaintReply>(`/complaints/${c._id}/message`, { text });
      setC(prev => (prev ? { ...prev, replies: [...prev.replies, res.data] } : prev));
      setMessage('');
      toast(`Sent to ${resident} in the complaint thread`);
    } catch (err) {
      toast(friendlyError(err, 'Could not send. Please try again.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const subtitle = c ? [c.category, c.area_name].filter(Boolean).join(' · ') : '';
  const look = photoLook(c?.category || c?.title);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: BG }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={18} color={INK} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.barTitle} numberOfLines={1}>{c?.complaint_id || 'Complaint'}</Text>
          {subtitle ? <Text style={styles.barSub} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
      </View>

      {!c ? (
        <View style={styles.center}>
          {failed ? (
            <Pressable style={styles.retry} onPress={load}><Text style={styles.retryText}>Try again</Text></Pressable>
          ) : <ActivityIndicator color={TEAL} size="large" />}
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
            <Pressable
              onPress={() => c.photo && setViewer(c.photo)}
              disabled={!c.photo}
              style={[styles.photo, { backgroundColor: look.bg }]}
            >
              {c.photo ? (
                <Image source={{ uri: c.photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
              ) : (
                <Ionicons name={look.icon} size={34} color="rgba(255,255,255,0.85)" />
              )}
              <View style={styles.photoTag}>
                <Text style={styles.photoTagText}>{c.photo ? 'Photo from resident' : 'No photo from resident'}</Text>
              </View>
            </Pressable>

            <View style={styles.card}>
              <Text style={styles.section}>What's happened so far</Text>
              {steps.map((s, i) => (
                <View key={s.key} style={styles.step}>
                  <View style={styles.rail}>
                    <View style={[styles.dot, { backgroundColor: s.dot }]} />
                    {i < steps.length - 1 ? <View style={styles.line} /> : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: i < steps.length - 1 ? 14 : 0 }}>
                    <Text style={[styles.stepTitle, s.titleColor ? { color: s.titleColor } : null]}>{s.title}</Text>
                    {s.text ? <Text style={styles.stepText}>{s.text}</Text> : null}
                    {s.voice ? (
                      <Pressable style={styles.fileBtn} onPress={() => openLink(s.voice!.url)}>
                        <Ionicons name="mic-outline" size={15} color={TEAL} />
                        <Text style={styles.fileText}>Play voice note{s.voice.seconds ? ` (${Math.round(s.voice.seconds)}s)` : ''}</Text>
                      </Pressable>
                    ) : null}
                    {s.reply?.image ? (
                      <Pressable onPress={() => setViewer(s.reply!.image)} style={styles.replyPhoto}>
                        <Image source={{ uri: s.reply.image }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                      </Pressable>
                    ) : null}
                    {s.reply?.video ? (
                      <Pressable style={styles.fileBtn} onPress={() => openLink(s.reply!.video!)}>
                        <Ionicons name="videocam-outline" size={15} color={TEAL} />
                        <Text style={styles.fileText}>Play video</Text>
                      </Pressable>
                    ) : null}
                    {s.reply?.voice ? (
                      <Pressable style={styles.fileBtn} onPress={() => openLink(s.reply!.voice!)}>
                        <Ionicons name="mic-outline" size={15} color={TEAL} />
                        <Text style={styles.fileText}>Play voice note</Text>
                      </Pressable>
                    ) : null}
                    <Text style={styles.stepWhen}>{when(s.at)}</Text>
                  </View>
                </View>
              ))}
            </View>

            {allowed ? (
              <View style={styles.card}>
                <Text style={styles.msgTitle}>Message {resident}</Text>
                <View style={styles.msgRow}>
                  <TextInput
                    style={[styles.msgInput, focused && styles.msgInputOn]}
                    value={message}
                    onChangeText={setMessage}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    placeholder="e.g. I've spoken to the team, fixing today"
                    placeholderTextColor={GREY}
                    maxLength={1000}
                    returnKeyType="send"
                    onSubmitEditing={send}
                  />
                  <Pressable
                    style={[styles.sendBtn, sending && { opacity: 0.6 }]}
                    onPress={send}
                    disabled={sending}
                    accessibilityLabel="Send message"
                  >
                    {sending ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="paper-plane-outline" size={18} color="#FFFFFF" />}
                  </Pressable>
                </View>
                <Text style={styles.msgHint}>
                  Shows in the complaint thread as "{signature || 'you'}". Phone numbers stay private.
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {!open ? (
            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
              <View style={styles.resolvedBar}>
                <Ionicons name="checkmark-circle-outline" size={19} color="#16A34A" />
                <Text style={styles.resolvedText}>Resolved{c.resolved_at ? ` ·  ${dateTime(c.resolved_at)}` : ''}</Text>
              </View>
            </View>
          ) : allowed && !c.rep_escalation ? (
            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
              <Pressable style={styles.escalateBtn} onPress={() => setEscalating(c)}>
                <Ionicons name="arrow-up" size={18} color="#FFFFFF" />
                <Text style={styles.escalateText}>Escalate to a department</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      )}

      <EscalateSheet complaint={escalating} onClose={() => setEscalating(null)} onDone={() => load()} />

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)}>
          {viewer ? <Image source={{ uri: viewer }} style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}
          <Text style={styles.viewerHint}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  back: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...soft,
  },
  barTitle: { fontSize: 17, fontWeight: '800', color: INK, letterSpacing: -0.2 },
  barSub: { fontSize: 12, color: '#64748B', marginTop: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { backgroundColor: TEAL, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 12 },
  retryText: { color: '#FFFFFF', fontWeight: '700' },
  photo: { height: 168, borderRadius: 20, overflow: 'hidden', marginBottom: 12, alignItems: 'center', justifyContent: 'center' },
  photoTag: {
    position: 'absolute', left: 10, bottom: 8, backgroundColor: 'rgba(15,23,42,0.55)',
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7,
  },
  photoTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 16, marginBottom: 12, ...soft },
  section: { fontSize: 15, fontWeight: '800', color: INK, marginBottom: 12 },
  step: { flexDirection: 'row', gap: 12 },
  rail: { width: 12, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  line: { flex: 1, width: 1.5, backgroundColor: '#E2E8F0', marginTop: 3 },
  stepTitle: { fontSize: 13.5, fontWeight: '800', color: INK },
  stepText: { fontSize: 12.5, color: TEXT, marginTop: 3, lineHeight: 18 },
  stepWhen: { fontSize: 11, color: GREY, marginTop: 3 },
  replyPhoto: { marginTop: 8, height: 140, borderRadius: 12, overflow: 'hidden', backgroundColor: '#EEF2F4' },
  fileBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 6,
    backgroundColor: '#E8F5F2', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 9,
  },
  fileText: { fontSize: 12.5, fontWeight: '700', color: TEAL },
  msgTitle: { fontSize: 13.5, fontWeight: '800', color: INK },
  msgRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  msgInput: {
    flex: 1, height: 42, borderRadius: 14, borderWidth: 1, borderColor: '#EDF0F4', backgroundColor: '#F6F8FA',
    paddingHorizontal: 12, paddingVertical: 0, fontSize: 13.5, color: INK,
  },
  msgInputOn: { borderColor: TEAL, borderWidth: 1.5, backgroundColor: '#FFFFFF' },
  sendBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: TEAL, alignItems: 'center', justifyContent: 'center' },
  msgHint: { fontSize: 11, color: GREY, marginTop: 8, lineHeight: 15 },
  footer: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#FFFFFF' },
  resolvedBar: {
    height: 46, borderRadius: 14, backgroundColor: '#E6F8EE', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  resolvedText: { fontSize: 15, fontWeight: '800', color: '#16A34A' },
  escalateBtn: { height: 48, borderRadius: 14, backgroundColor: TEAL, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  escalateText: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '700' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center' },
  viewerHint: { color: '#CBD5E1', fontSize: 13, marginTop: 14 },
});
