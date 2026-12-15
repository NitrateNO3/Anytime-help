// Home (matches the screen recording design):
// header, profile card with Post update / Announce, "Ward today" numbers,
// Needs your attention, Open complaints by type, Your recent announcements.
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { saveProfile, type RepProfile } from '../../lib/session';
import { setOverdueBadge } from '../../lib/badge';
import { categoryStyle, compact, fullNumber, shortDate, timeOfDay } from '../../lib/format';
import type { ComplaintItem, Dashboard } from '../../lib/types';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import ComplaintCard from '../../components/ComplaintCard';
import EscalateSheet from '../../components/EscalateSheet';
import { useAppAlert } from '../../components/AppAlert';
import { Image as CoverImage } from 'expo-image';
import { COVER_DEFAULT, COVER_SCRIM, CoverEditButton, usePictureEditor } from '../../components/PictureSheet';

// Last dashboard, so returning to Home shows it at once while it refreshes
let lastDashboard: Dashboard | null = null;

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const [data, setData] = useState<Dashboard | null>(lastDashboard);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [escalating, setEscalating] = useState<ComplaintItem | null>(null);
  const loadingRef = useRef(false);
  const coverRef = useRef<React.ComponentRef<typeof View>>(null);
  const avatarRef = useRef<React.ComponentRef<typeof View>>(null);

  const load = useCallback(async (pull = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (pull) setRefreshing(true);
    try {
      const res = await api.get<Dashboard>('/dashboard');
      lastDashboard = res.data;
      setData(res.data);
      setFailed(false);
      setOverdueBadge(res.data.stats.overdue);
      saveProfile(res.data.profile).catch(() => {});
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        setFailed(true);
        if (pull || lastDashboard) toast(friendlyError(err, 'Could not refresh. Please try again.'), 'error');
      }
    } finally {
      loadingRef.current = false;
      setRefreshing(false);
    }
  }, [toast]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Profile photo / background changed from here: update the dashboard in place
  const pics = usePictureEditor((profile: RepProfile) => {
    setData(d => {
      if (!d) return d;
      const next = { ...d, profile };
      lastDashboard = next;
      return next;
    });
  }, data?.profile);

  const onEscalated = (updated: ComplaintItem) => {
    setData(d => d ? { ...d, attention: d.attention.map(c => (c._id === updated._id ? updated : c)) } : d);
    load();
  };

  const p = data?.profile;
  const s = data?.stats;
  const subtitle = p
    ? [[p.designation, p.ward ? `Ward ${p.ward}` : ''].filter(Boolean).join(', '), (p.areas || []).join(' & ')].filter(Boolean).join(' · ')
    : '';
  const wardTitle = p?.ward ? `Ward ${p.ward} today` : 'Your area today';
  const maxType = Math.max(1, ...(data?.by_type || []).map(t => t.count));

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={C.teal} colors={[C.teal]} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Header: the official's background picture (or teal), with a dark fade so the text stays readable */}
        <View ref={coverRef} collapsable={false} style={[styles.header, { paddingTop: insets.top + 10 }]}>
          {p?.cover_photo ? (
            <CoverImage source={{ uri: p.cover_photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          ) : (
            <LinearGradient colors={COVER_DEFAULT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          )}
          <LinearGradient colors={COVER_SCRIM} style={StyleSheet.absoluteFill} />
          {/* Tap the background to see it full screen (buttons on top keep their own taps) */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => pics.view('cover', coverRef.current)} accessibilityLabel="View background picture" />
          {pics.busy === 'cover' ? <View style={styles.coverBusy}><ActivityIndicator color="#FFFFFF" /></View> : null}

          <View style={styles.headerRow}>
            <View style={styles.brand}>
              <Image source={require('../../../assets/images/logo.png')} style={styles.brandLogo} />
              <View>
                <Text style={styles.brandName}>AnytimeHelp</Text>
                <Text style={styles.brandSub}>Public Representatives</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={styles.roundBtn} onPress={() => router.push({ pathname: '/compose', params: { kind: 'update', photo: '1' } })} accessibilityLabel="Post a photo update">
                <Ionicons name="camera-outline" size={20} color={C.ink} />
              </Pressable>
              <Pressable style={styles.roundBtn} onPress={() => router.push({ pathname: '/(tabs)/complaints', params: { filter: 'overdue' } })} accessibilityLabel="Overdue complaints">
                <Ionicons name="notifications-outline" size={20} color={C.ink} />
                {s && s.overdue > 0 ? <View style={styles.dot} /> : null}
              </Pressable>
            </View>
          </View>
          {p ? <CoverEditButton onPress={() => pics.open('cover')} style={styles.coverEdit} /> : null}
        </View>

        {!data ? (
          failed ? (
            <View style={styles.center}>
              <Ionicons name="cloud-offline-outline" size={40} color={C.faint} />
              <Text style={styles.emptyTitle}>Could not load your dashboard</Text>
              <Pressable style={styles.retry} onPress={() => load(true)}><Text style={styles.retryText}>Try again</Text></Pressable>
            </View>
          ) : (
            <View style={styles.center}><ActivityIndicator color={C.teal} size="large" /></View>
          )
        ) : (
          <>
            {/* Profile card */}
            <View style={styles.profileWrap}>
              <Pressable style={styles.avatarFloat} onPress={() => pics.view('photo', avatarRef.current, 4)} accessibilityRole="button" accessibilityLabel="View profile photo">
                <View ref={avatarRef} collapsable={false}><Avatar uri={p?.photo} name={p?.name} size={92} /></View>
                {pics.busy === 'photo' ? <View style={styles.photoBusy}><ActivityIndicator color="#FFFFFF" /></View> : null}
              </Pressable>
              <View style={styles.profileCard}>
                <View style={styles.nameRow}>
                  <Text style={styles.name} numberOfLines={1}>{p?.name}</Text>
                  {p?.verified ? <Ionicons name="checkmark-circle" size={19} color={C.verified} /> : null}
                </View>
                {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}

                <View style={styles.statsRow}>
                  <View style={styles.stat}>
                    <Text style={styles.statValue}>{compact(s?.followers || 0)}</Text>
                    <Text style={styles.statLabel}>Followers</Text>
                  </View>
                  <View style={[styles.stat, styles.statMid]}>
                    <Text style={styles.statValue}>{fullNumber(s?.residents || 0)}</Text>
                    <Text style={styles.statLabel}>Residents</Text>
                  </View>
                  <Pressable style={styles.stat} onPress={() => router.push({ pathname: '/(tabs)/complaints', params: { filter: 'open' } })}>
                    <Text style={[styles.statValue, { color: C.teal }]}>{fullNumber(s?.open || 0)}</Text>
                    <Text style={styles.statLabel}>Open issues</Text>
                  </Pressable>
                </View>

                <View style={styles.actions}>
                  <Pressable style={styles.postBtn} onPress={() => router.push({ pathname: '/compose', params: { kind: 'update' } })}>
                    <Ionicons name="radio-outline" size={17} color={C.ink} />
                    <Text style={styles.postText}>Post update</Text>
                  </Pressable>
                  <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/compose', params: { kind: 'notice' } })}>
                    <LinearGradient colors={[C.orange, C.orange2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.announceBtn}>
                      <Ionicons name="megaphone-outline" size={17} color="#FFFFFF" />
                      <Text style={styles.announceText}>Announce</Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Ward today */}
            <LinearGradient colors={['#0F5B52', '#14695E', '#0D4F47']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.today}>
              <View style={styles.todayHead}>
                <Text style={styles.todayTitle}>{wardTitle}</Text>
                <View style={styles.liveRow}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>Live · {timeOfDay(new Date(data.updated_at))}</Text>
                </View>
              </View>
              <View style={styles.todayRow}>
                {[
                  { n: s?.open || 0, label: 'Open', bar: '#FFFFFF', filter: 'open' },
                  { n: s?.overdue || 0, label: 'Overdue', bar: '#F87171', filter: 'overdue' },
                  { n: s?.escalated || 0, label: 'Escalated', bar: C.amber, filter: 'escalated' },
                  { n: s?.resolved_this_week || 0, label: 'Resolved this week', bar: '#4ADE80', filter: 'resolved' },
                ].map((t, i) => (
                  <Pressable
                    key={t.label}
                    style={[styles.todayCell, i > 0 && styles.todayDivider]}
                    onPress={() => router.push({ pathname: '/(tabs)/complaints', params: { filter: t.filter } })}
                  >
                    <Text style={styles.todayNum}>{t.n}</Text>
                    <View style={[styles.todayBar, { backgroundColor: t.bar }]} />
                    <Text style={styles.todayLabel} numberOfLines={2}>{t.label}</Text>
                  </Pressable>
                ))}
              </View>
            </LinearGradient>

            {/* Needs your attention */}
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Needs your attention</Text>
                <Text style={styles.sectionSub}>Open the longest, or affecting the most residents</Text>
              </View>
              <Pressable onPress={() => router.push({ pathname: '/(tabs)/complaints', params: { filter: 'open' } })} hitSlop={8}>
                <Text style={styles.seeAll}>See all</Text>
              </Pressable>
            </View>
            <View style={styles.list}>
              {data.attention.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="checkmark-done-circle-outline" size={30} color={C.green} />
                  <Text style={styles.emptyText}>No open complaints right now.</Text>
                </View>
              ) : data.attention.map(c => (
                <ComplaintCard
                  key={c._id}
                  item={c}
                  onPress={() => router.push(`/complaint/${c._id}`)}
                  onEscalate={() => setEscalating(c)}
                />
              ))}
            </View>

            {/* Open complaints by type */}
            {data.by_type.length > 0 ? (
              <View style={[styles.panel, { marginTop: 18 }]}>
                <Text style={styles.panelTitle}>Open complaints by type</Text>
                {data.by_type.map(t => {
                  const cs = categoryStyle(t.category);
                  return (
                    <Pressable
                      key={t.category}
                      style={styles.typeRow}
                      onPress={() => router.push({ pathname: '/(tabs)/complaints', params: { filter: 'open', category: t.category } })}
                    >
                      <View style={[styles.typeIcon, { backgroundColor: cs.soft }]}>
                        <MaterialCommunityIcons name={cs.icon} size={16} color={cs.color} />
                      </View>
                      <Text style={styles.typeName} numberOfLines={1}>{t.category}</Text>
                      <View style={styles.track}>
                        <View style={[styles.fill, { width: `${Math.max(8, (t.count / maxType) * 100)}%`, backgroundColor: cs.bar }]} />
                      </View>
                      <Text style={styles.typeCount}>{t.count}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {/* Recent announcements */}
            <View style={[styles.sectionHead, { marginTop: 22 }]}>
              <Text style={[styles.sectionTitle, { flex: 1 }]}>Your recent announcements</Text>
              <Pressable onPress={() => router.push('/(tabs)/channel')} hitSlop={8}>
                <Text style={styles.seeAll}>See all</Text>
              </Pressable>
            </View>
            <View style={styles.list}>
              {data.announcements.length === 0 ? (
                <Pressable style={styles.emptyCard} onPress={() => router.push({ pathname: '/compose', params: { kind: 'notice' } })}>
                  <Ionicons name="megaphone-outline" size={28} color={C.orange2} />
                  <Text style={styles.emptyText}>No announcements yet. Tap to post your first one.</Text>
                </Pressable>
              ) : data.announcements.map(a => (
                <View key={a._id} style={styles.annCard}>
                  <View style={styles.annMeta}>
                    <View style={[styles.tag, a.kind === 'event' ? { backgroundColor: C.greenSoft } : { backgroundColor: C.blueSoft }]}>
                      <Text style={[styles.tagText, { color: a.kind === 'event' ? C.greenText : C.blue }]}>{a.kind === 'event' ? 'EVENT' : 'NOTICE'}</Text>
                    </View>
                    <Text style={styles.annMetaText}>{shortDate(a.createdAt)} · Followers</Text>
                  </View>
                  <Text style={styles.annTitle} numberOfLines={2}>{(a.text || 'Photo').split('\n')[0]}</Text>
                  <View style={styles.seenRow}>
                    <Ionicons name="eye-outline" size={14} color={C.muted} />
                    <Text style={styles.seenText}>Seen by {fullNumber(a.seen)} of {fullNumber(a.audience)}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {pics.sheet}
      <EscalateSheet complaint={escalating} onClose={() => setEscalating(null)} onDone={onEscalated} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 96, overflow: 'hidden', backgroundColor: C.teal },
  coverBusy: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,23,42,0.35)' },
  coverEdit: { position: 'absolute', right: 16, bottom: 60 },
  photoBusy: {
    position: 'absolute', left: 4, top: 4, width: 92, height: 92, borderRadius: 46,
    backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(15,23,42,0.42)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)',
    paddingLeft: 5, paddingRight: 14, paddingVertical: 5, borderRadius: 30,
  },
  brandLogo: { width: 36, height: 36, borderRadius: 9 },
  brandName: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3 },
  brandSub: { fontSize: 10.5, color: '#E2E8F0', fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 3 },
  roundBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.88)',
    alignItems: 'center', justifyContent: 'center',
  },
  dot: { position: 'absolute', top: 9, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: C.red, borderWidth: 1.5, borderColor: '#FFFFFF' },

  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 80, gap: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: C.ink2 },
  retry: { backgroundColor: C.teal, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 12 },
  retryText: { color: '#FFFFFF', fontWeight: '700' },

  profileWrap: { marginTop: -50, paddingTop: 50 },
  avatarFloat: { position: 'absolute', top: 0, alignSelf: 'center', zIndex: 2 },
  profileCard: {
    backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 58,
    paddingHorizontal: 16, paddingBottom: 18,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  name: { fontSize: 21, fontWeight: '800', color: C.ink, maxWidth: '85%' },
  subtitle: { fontSize: 13, color: C.muted, textAlign: 'center', marginTop: 4 },
  statsRow: { flexDirection: 'row', marginTop: 16, borderWidth: 1, borderColor: C.line, borderRadius: 14 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  statMid: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.line },
  statValue: { fontSize: 18, fontWeight: '800', color: C.ink },
  statLabel: { fontSize: 12, color: C.muted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  postBtn: {
    flex: 1, height: 48, borderRadius: radius.button, borderWidth: 1, borderColor: C.line, backgroundColor: '#FFFFFF',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, ...shadow,
  },
  postText: { fontSize: 15, fontWeight: '700', color: C.ink },
  announceBtn: { height: 48, borderRadius: radius.button, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  announceText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },

  today: { marginHorizontal: 16, marginTop: 16, borderRadius: 20, padding: 16, ...shadow, shadowOpacity: 0.15 },
  todayHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  todayTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#86EFAC' },
  liveText: { fontSize: 11.5, color: '#CFE7E2', fontWeight: '600' },
  todayRow: { flexDirection: 'row', marginTop: 14 },
  todayCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  todayDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.16)' },
  todayNum: { fontSize: 26, fontWeight: '800', color: '#FFFFFF' },
  todayBar: { width: 16, height: 3, borderRadius: 2, marginTop: 4, marginBottom: 6 },
  todayLabel: { fontSize: 11.5, color: '#D7EEEA', textAlign: 'center', fontWeight: '600' },

  sectionHead: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16, marginTop: 20, marginBottom: 10, gap: 10 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  sectionSub: { fontSize: 12.5, color: C.muted, marginTop: 2 },
  seeAll: { fontSize: 13.5, fontWeight: '700', color: C.teal, marginTop: 2 },
  list: { paddingHorizontal: 16, gap: 12 },
  emptyCard: {
    backgroundColor: C.card, borderRadius: radius.card, padding: 20, alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: C.line,
  },
  emptyText: { fontSize: 14, color: C.muted, textAlign: 'center' },

  panel: { marginHorizontal: 16, backgroundColor: C.card, borderRadius: radius.card, padding: 16, borderWidth: 1, borderColor: C.line, ...shadow },
  panelTitle: { fontSize: 15.5, fontWeight: '800', color: C.ink, marginBottom: 6 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  typeIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  typeName: { width: 96, fontSize: 13.5, color: C.ink2, fontWeight: '600' },
  track: { flex: 1, height: 7, borderRadius: 4, backgroundColor: '#EEF2F4', overflow: 'hidden' },
  fill: { height: 7, borderRadius: 4 },
  typeCount: { width: 26, textAlign: 'right', fontSize: 13.5, fontWeight: '700', color: C.ink },

  annCard: { backgroundColor: C.card, borderRadius: radius.card, padding: 14, borderWidth: 1, borderColor: C.line, ...shadow },
  annMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  tagText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5 },
  annMetaText: { fontSize: 12, color: C.faint },
  annTitle: { fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 7 },
  seenRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  seenText: { fontSize: 12.5, color: C.muted },
});
