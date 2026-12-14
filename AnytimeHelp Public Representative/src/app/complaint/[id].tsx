// One complaint: details, photo, the conversation so far (read only) and Escalate.
// Representatives watch and escalate; replying and status changes stay with the
// society staff and admin.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { categoryStyle, dateTime, STATUS_LABEL } from '../../lib/format';
import type { ComplaintDetails, ComplaintItem } from '../../lib/types';
import { C, radius, shadow } from '../../lib/theme';
import EscalateSheet from '../../components/EscalateSheet';
import { useAppAlert } from '../../components/AppAlert';

const ROLE_LABEL: Record<string, string> = { Admin: 'Admin', Staff: 'Staff', Member: 'Committee member', Resident: 'Resident' };

export default function ComplaintDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const [c, setC] = useState<ComplaintDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [escalating, setEscalating] = useState<ComplaintItem | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);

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

  const cs = categoryStyle(c?.category || c?.title);
  const open = c ? c.status === 'PENDING' || c.status === 'IN_PROGRESS' : false;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={C.ink} />
        </Pressable>
        <Text style={styles.barTitle} numberOfLines={1}>{c?.complaint_id ? `#${c.complaint_id}` : 'Complaint'}</Text>
        <View style={{ width: 40 }} />
      </View>

      {!c ? (
        <View style={styles.center}>
          {failed ? (
            <Pressable style={styles.retry} onPress={load}><Text style={styles.retryText}>Try again</Text></Pressable>
          ) : <ActivityIndicator color={C.teal} size="large" />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 110 }}>
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={[styles.iconBox, { backgroundColor: cs.soft }]}>
                <MaterialCommunityIcons name={cs.icon} size={24} color={cs.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{c.title}</Text>
                <Text style={styles.muted}>{c.category}</Text>
              </View>
            </View>

            <View style={styles.pills}>
              <View style={[styles.pill, { backgroundColor: open ? '#FEF3C7' : C.greenSoft }]}>
                <Text style={[styles.pillText, { color: open ? '#B45309' : C.greenText }]}>{STATUS_LABEL[c.status] || c.status}</Text>
              </View>
              {open ? (
                <View style={[styles.pill, { backgroundColor: c.overdue ? C.redSoft : '#F1F5F9' }]}>
                  <Text style={[styles.pillText, { color: c.overdue ? C.red : C.muted }]}>
                    {c.days_open} {c.days_open === 1 ? 'day' : 'days'}{c.overdue ? ' · overdue' : ' open'}
                  </Text>
                </View>
              ) : null}
              <View style={[styles.pill, { backgroundColor: '#F1F5F9' }]}>
                <Text style={styles.pillText}>{c.affected} {c.affected === 1 ? 'resident' : 'residents'} affected</Text>
              </View>
              {c.is_escalated ? (
                <View style={[styles.pill, { backgroundColor: C.redSoft }]}>
                  <Text style={[styles.pillText, { color: C.red }]}>Escalated in society</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={16} color={C.muted} />
              <Text style={styles.infoText}>{[c.location, c.address, c.area_name].filter(Boolean).join(', ') || 'Location not given'}</Text>
            </View>
            <View style={styles.infoRow}>
              <Ionicons name="time-outline" size={16} color={C.muted} />
              <Text style={styles.infoText}>Raised {dateTime(c.created_at)}{c.resolved_at ? ` · Resolved ${dateTime(c.resolved_at)}` : ''}</Text>
            </View>

            {c.description ? <Text style={styles.desc}>{c.description}</Text> : null}
            {c.voice_note ? (
              <Pressable style={styles.fileBtn} onPress={() => openLink(c.voice_note!)}>
                <Ionicons name="mic-outline" size={17} color={C.teal} />
                <Text style={styles.fileText}>Play voice note{c.voice_duration ? ` (${Math.round(c.voice_duration)}s)` : ''}</Text>
              </Pressable>
            ) : null}
            {c.photo ? (
              <Pressable onPress={() => setViewer(c.photo)} style={styles.photo}>
                <Image source={{ uri: c.photo }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
              </Pressable>
            ) : null}
          </View>

          {/* Escalation */}
          {c.rep_escalation ? (
            <View style={[styles.card, styles.escalatedCard]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="arrow-up-circle" size={20} color={C.orangeText} />
                <Text style={styles.escalatedTitle}>Escalated to {c.rep_escalation.department}</Text>
              </View>
              <Text style={styles.muted}>By {c.rep_escalation.by_name || 'you'} · {dateTime(c.rep_escalation.at)}</Text>
              {c.rep_escalation.note ? <Text style={[styles.desc, { marginTop: 8 }]}>{c.rep_escalation.note}</Text> : null}
              {open ? (
                <Pressable onPress={() => setEscalating(c)} style={styles.linkRow} hitSlop={6}>
                  <Text style={styles.link}>Escalate again</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Conversation */}
          <Text style={styles.section}>Updates on this complaint</Text>
          {c.replies.length === 0 ? (
            <View style={styles.card}><Text style={styles.muted}>No replies yet.</Text></View>
          ) : c.replies.map(r => (
            <View key={r._id} style={[styles.reply, (r.role === 'Admin' || r.role === 'Staff') && styles.replyTeam]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={styles.replyWho} numberOfLines={1}>{r.name} · {ROLE_LABEL[r.role] || r.role}</Text>
                <Text style={styles.replyWhen}>{dateTime(r.created_at)}</Text>
              </View>
              {r.text ? <Text style={styles.replyText}>{r.text}</Text> : null}
              {r.image ? (
                <Pressable onPress={() => setViewer(r.image)} style={[styles.photo, { height: 150, marginTop: 8 }]}>
                  <Image source={{ uri: r.image }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                </Pressable>
              ) : null}
              {r.video ? (
                <Pressable style={styles.fileBtn} onPress={() => openLink(r.video!)}>
                  <Ionicons name="videocam-outline" size={17} color={C.teal} />
                  <Text style={styles.fileText}>Play video</Text>
                </Pressable>
              ) : null}
              {r.voice ? (
                <Pressable style={styles.fileBtn} onPress={() => openLink(r.voice!)}>
                  <Ionicons name="mic-outline" size={17} color={C.teal} />
                  <Text style={styles.fileText}>Play voice note</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}

      {c && open && !c.rep_escalation ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <Pressable style={styles.escalateBtn} onPress={() => setEscalating(c)}>
            <Ionicons name="arrow-up" size={18} color="#FFFFFF" />
            <Text style={styles.escalateText}>Escalate to a department</Text>
          </Pressable>
        </View>
      ) : null}

      <EscalateSheet complaint={escalating} onClose={() => setEscalating(null)} onDone={() => load()} />

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)}>
          {viewer ? <Image source={{ uri: viewer }} style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}
          <Text style={styles.viewerHint}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 8, backgroundColor: C.bg },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  barTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: C.ink },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { backgroundColor: C.teal, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 12 },
  retryText: { color: '#FFFFFF', fontWeight: '700' },
  card: { backgroundColor: C.card, borderRadius: radius.card, padding: 16, borderWidth: 1, borderColor: C.line, ...shadow, marginBottom: 12 },
  iconBox: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  muted: { fontSize: 13, color: C.muted, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6 },
  pillText: { fontSize: 12, fontWeight: '700', color: C.muted },
  infoRow: { flexDirection: 'row', gap: 6, marginTop: 10, alignItems: 'flex-start' },
  infoText: { flex: 1, fontSize: 13.5, color: C.ink2, lineHeight: 19 },
  desc: { fontSize: 14.5, color: C.ink2, lineHeight: 21, marginTop: 12 },
  fileBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10,
    backgroundColor: C.tealSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
  },
  fileText: { fontSize: 13.5, fontWeight: '700', color: C.teal },
  photo: { marginTop: 12, height: 200, borderRadius: 14, overflow: 'hidden', backgroundColor: '#EEF2F4' },
  escalatedCard: { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' },
  escalatedTitle: { fontSize: 15, fontWeight: '800', color: C.orangeText },
  linkRow: { marginTop: 10, alignSelf: 'flex-start' },
  link: { fontSize: 13.5, fontWeight: '700', color: C.teal },
  section: { fontSize: 16, fontWeight: '800', color: C.ink, marginTop: 8, marginBottom: 10 },
  reply: { backgroundColor: C.card, borderRadius: 14, padding: 12, marginBottom: 10, borderLeftWidth: 3, borderLeftColor: '#93C5FD' },
  replyTeam: { borderLeftColor: C.tealLine, backgroundColor: '#F7FBFA' },
  replyWho: { flex: 1, fontSize: 13, fontWeight: '700', color: C.ink2 },
  replyWhen: { fontSize: 11.5, color: C.faint },
  replyText: { fontSize: 14, color: C.ink2, marginTop: 6, lineHeight: 20 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: 'rgba(242,246,246,0.96)' },
  escalateBtn: { height: 52, borderRadius: 14, backgroundColor: C.teal, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  escalateText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center' },
  viewerHint: { color: '#CBD5E1', fontSize: 13, marginTop: 14 },
});
