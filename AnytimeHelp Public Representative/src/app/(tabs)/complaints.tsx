// Complaints in the representative's areas.
// Top: ward totals and "Oldest first / Newest first"; search; area cards to
// focus one area ("Areas · tap to focus"); status tabs with counts; then the
// list grouped by area, each group with "Only <area>" to focus it.
// Opened from Home with params: filter (open | overdue | escalated | resolved), category.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { api, friendlyError } from '../../lib/api';
import { setOverdueBadge } from '../../lib/badge';
import type { ComplaintItem, ComplaintSummary } from '../../lib/types';
import { C, TAB_BAR_SPACE } from '../../lib/theme';
import ComplaintRow from '../../components/ComplaintRow';
import { useAppAlert } from '../../components/AppAlert';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'escalated', label: 'Escalated' },
  { key: 'resolved', label: 'Resolved' },
] as const;
type TabKey = typeof TABS[number]['key'];

type Section = { title: string; areaId: string | null; data: ComplaintItem[] };

export default function ComplaintsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const params = useLocalSearchParams<{ filter?: string; category?: string }>();

  const [tab, setTab] = useState<TabKey>('open');
  const [area, setArea] = useState<string | null>(null); // focused area id; null = whole ward
  const [newest, setNewest] = useState(false);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [summary, setSummary] = useState<ComplaintSummary | null>(null);
  const [items, setItems] = useState<ComplaintItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);

  // Filters passed from Home (e.g. tapping "Overdue")
  useEffect(() => {
    if (params.filter && TABS.some(t => t.key === params.filter)) setTab(params.filter as TabKey);
    setCategory(typeof params.category === 'string' ? params.category : '');
  }, [params.filter, params.category]);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(id);
  }, [search]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await api.get<ComplaintSummary>('/complaints/summary', { params: { area: area || undefined } });
      setSummary(res.data);
      if (!area) setOverdueBadge(res.data.tabs.overdue);
    } catch {
      // The list shows its own error; the counts just stay as they were
    }
  }, [area]);

  const load = useCallback(async (nextPage: number, mode: 'first' | 'more' | 'pull') => {
    const rid = ++requestId.current;
    if (mode === 'first') setLoading(true);
    if (mode === 'more') setLoadingMore(true);
    if (mode === 'pull') setRefreshing(true);
    try {
      const res = await api.get('/complaints', {
        params: {
          filter: tab,
          area: area || undefined,
          sort: newest ? 'newest' : 'oldest',
          category: category || undefined,
          search: debounced || undefined,
          page: nextPage,
          limit: 30,
        },
      });
      if (rid !== requestId.current) return; // a newer filter was picked meanwhile
      setItems(prev => (nextPage === 1 ? res.data.items : [...prev, ...res.data.items]));
      setPage(nextPage);
      setHasMore(res.data.has_more);
    } catch (err: any) {
      if (rid === requestId.current && err?.response?.status !== 401) {
        toast(friendlyError(err, 'Could not load complaints.'), 'error');
      }
    } finally {
      if (rid === requestId.current) {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  }, [tab, area, newest, category, debounced, toast]);

  useEffect(() => { load(1, 'first'); }, [load]);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  // Coming back from a complaint (escalated, messaged): refresh the counts
  useFocusEffect(useCallback(() => { loadSummary(); }, [loadSummary]));

  const refresh = () => { load(1, 'pull'); loadSummary(); };

  // Group by block / phase, in the order the list comes (oldest / newest first)
  const sections = useMemo<Section[]>(() => {
    const groups = new Map<string, Section>();
    for (const c of items) {
      const key = c.locality?.key || c.area_name || 'other';
      const name = c.locality?.name || c.area_name || 'Other';
      if (!groups.has(key)) groups.set(key, { title: name, areaId: c.locality?.key || null, data: [] });
      groups.get(key)!.data.push(c);
    }
    return [...groups.values()];
  }, [items]);

  const ward = summary?.ward ? `Ward ${summary.ward}` : 'Your ward';
  const whole = summary?.whole;
  const areaCards = [
    { _id: null as string | null, name: 'Whole ward', open: whole?.open || 0, overdue: whole?.overdue || 0 },
    ...(summary?.areas || []),
  ];

  const header = (
    <View>
      <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Complaints</Text>
          <Text style={styles.sub}>
            {whole ? `${ward} · ${whole.open} open · ${whole.overdue} overdue` : ' '}
          </Text>
        </View>
        <Pressable style={styles.sortBtn} onPress={() => setNewest(v => !v)} accessibilityRole="button">
          <Text style={styles.sortText}>{newest ? 'Newest first' : 'Oldest first'}</Text>
        </Pressable>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={C.faint} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search issue, house no. or ID"
          placeholderTextColor={C.faint}
          returnKeyType="search"
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} hitSlop={8}><Ionicons name="close-circle" size={18} color={C.faint} /></Pressable>
        ) : null}
      </View>

      <Text style={styles.areasLabel}>AREAS · TAP TO FOCUS</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.areas}>
        {areaCards.map(a => {
          const on = area === a._id;
          return (
            <Pressable key={a._id || 'all'} onPress={() => setArea(a._id)} style={[styles.areaCard, on && styles.areaCardOn]}>
              {on ? (
                <LinearGradient colors={['#1F7A6C', '#0F5B52']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 18 }]} />
              ) : null}
              <Text style={[styles.areaName, on && { color: '#FFFFFF' }]} numberOfLines={1}>{a.name}</Text>
              <Text style={[styles.areaOpen, on && { color: '#FFFFFF' }]}>
                {a.open}<Text style={[styles.areaOpenSmall, on && { color: '#FFFFFF' }]}>{'  open'}</Text>
              </Text>
              <Text style={[styles.areaState, { color: a.overdue ? (on ? '#FECACA' : '#DC2626') : (on ? '#FFFFFF' : '#16A34A') }]}>
                {a.overdue ? `${a.overdue} overdue` : a.open ? 'On track' : 'All clear'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.tabs}>
        {TABS.map(t => {
          const on = tab === t.key;
          const n = summary?.tabs[t.key];
          return (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, on && styles.tabOn]}>
              <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>
                {t.label}{n !== undefined ? <Text style={styles.tabCount}>{`  ${n}`}</Text> : null}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {category ? (
        <View style={styles.categoryRow}>
          <Text style={styles.categoryText}>Type: {category}</Text>
          <Pressable onPress={() => setCategory('')} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <Ionicons name="close" size={15} color={C.teal} />
            <Text style={styles.clear}>Clear</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <SectionList
        sections={loading ? [] : sections}
        keyExtractor={c => c._id}
        ListHeaderComponent={header}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.groupHead}>
            <Text style={styles.groupTitle} numberOfLines={1}>{section.title}</Text>
            <Text style={styles.groupCount}>{section.data.length}</Text>
            {area ? (
              <Pressable onPress={() => setArea(null)} hitSlop={8} style={{ marginLeft: 'auto' }}>
                <Text style={styles.groupLink}>Show all areas</Text>
              </Pressable>
            ) : section.areaId ? (
              <Pressable onPress={() => setArea(section.areaId)} hitSlop={8} style={{ marginLeft: 'auto' }}>
                <Text style={styles.groupLink} numberOfLines={1}>Only {section.title}</Text>
              </Pressable>
            ) : null}
          </View>
        )}
        renderItem={({ item }) => (
          <ComplaintRow item={item} onPress={() => router.push(`/complaint/${item._id}`)} />
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={C.teal} style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>Nothing here. Try another area or status.</Text>
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={C.teal} style={{ marginVertical: 16 }} /> : undefined}
        onEndReached={() => { if (hasMore && !loadingMore && !loading) load(page + 1, 'more'); }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.teal} colors={[C.teal]} />}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}

// Colours of the Complaints design (a little cooler than the rest of the app)
const BG = '#F3F5F8';
const INK = '#0F172A';
const GREY = '#64748B';
const soft = {
  shadowColor: '#0F172A', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2,
};

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 27, fontWeight: '800', color: INK, letterSpacing: -0.4 },
  sub: { fontSize: 12.5, color: GREY, marginTop: 1 },
  sortBtn: { backgroundColor: '#FFFFFF', borderRadius: 22, paddingHorizontal: 22, paddingVertical: 10, ...soft },
  sortText: { fontSize: 13, fontWeight: '700', color: INK },
  searchBox: {
    marginHorizontal: 16, marginTop: 16, height: 42, borderRadius: 16, backgroundColor: '#FFFFFF',
    borderWidth: 1, borderColor: '#E8ECF1', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10,
  },
  searchInput: { flex: 1, fontSize: 14, color: INK, paddingVertical: 0 },
  areasLabel: { fontSize: 11, fontWeight: '800', color: '#8A97A8', letterSpacing: 1, marginTop: 18, marginHorizontal: 16 },
  areas: { paddingHorizontal: 16, gap: 8, paddingTop: 10, paddingBottom: 8 },
  areaCard: {
    width: 104, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 18, backgroundColor: '#FFFFFF', overflow: 'visible',
    ...soft,
  },
  areaCardOn: { backgroundColor: '#0F5B52', shadowColor: '#0F5B52', shadowOpacity: 0.3, shadowRadius: 10, elevation: 5 },
  areaName: { fontSize: 12, fontWeight: '700', color: INK },
  areaOpen: { fontSize: 20, fontWeight: '800', color: INK, marginTop: 6 },
  areaOpenSmall: { fontSize: 11, fontWeight: '600', color: INK },
  areaState: { fontSize: 11, fontWeight: '800', marginTop: 4 },
  tabs: {
    flexDirection: 'row', marginHorizontal: 16, marginTop: 10, marginBottom: 2, padding: 4,
    borderRadius: 22, backgroundColor: '#E8ECF1',
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 18 },
  tabOn: { backgroundColor: '#FFFFFF', ...soft },
  tabText: { fontSize: 12, fontWeight: '700', color: GREY },
  tabTextOn: { color: INK, fontWeight: '800' },
  tabCount: { fontSize: 10.5, fontWeight: '600', color: '#94A3B8' },
  categoryRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginTop: 8,
    backgroundColor: C.tealSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
  },
  categoryText: { fontSize: 13.5, fontWeight: '700', color: C.teal },
  clear: { fontSize: 13, fontWeight: '700', color: C.teal },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 18, marginTop: 18, marginBottom: 8 },
  groupTitle: { fontSize: 14.5, fontWeight: '800', color: INK, flexShrink: 1 },
  groupCount: {
    minWidth: 20, textAlign: 'center', fontSize: 10.5, fontWeight: '700', color: GREY, backgroundColor: '#E8ECF1',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, overflow: 'hidden',
  },
  groupLink: { fontSize: 12.5, fontWeight: '800', color: '#0F5B52' },
  empty: {
    marginHorizontal: 16, marginTop: 12, paddingVertical: 20, borderRadius: 16, backgroundColor: '#FFFFFF',
    alignItems: 'center', ...soft,
  },
  emptyText: { fontSize: 13, color: GREY },
});
