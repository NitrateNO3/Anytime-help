// Complaints in the representative's areas, with filters, search and Escalate.
// Opened from Home with params: filter (open | overdue | escalated | resolved | all), category.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { setOverdueBadge } from '../../lib/badge';
import type { ComplaintItem } from '../../lib/types';
import { C, TAB_BAR_SPACE } from '../../lib/theme';
import ComplaintCard from '../../components/ComplaintCard';
import EscalateSheet from '../../components/EscalateSheet';
import { useAppAlert } from '../../components/AppAlert';

const FILTERS = [
  { key: 'open', label: 'Open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'escalated', label: 'Escalated' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'all', label: 'All' },
] as const;
type FilterKey = typeof FILTERS[number]['key'];

export default function ComplaintsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const params = useLocalSearchParams<{ filter?: string; category?: string }>();

  const [filter, setFilter] = useState<FilterKey>('open');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [items, setItems] = useState<ComplaintItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [escalating, setEscalating] = useState<ComplaintItem | null>(null);
  const requestId = useRef(0);

  // Filters passed from Home (e.g. tapping "Overdue")
  useEffect(() => {
    if (params.filter && FILTERS.some(f => f.key === params.filter)) setFilter(params.filter as FilterKey);
    setCategory(typeof params.category === 'string' ? params.category : '');
  }, [params.filter, params.category]);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async (nextPage: number, mode: 'first' | 'more' | 'pull') => {
    const rid = ++requestId.current;
    if (mode === 'first') setLoading(true);
    if (mode === 'more') setLoadingMore(true);
    if (mode === 'pull') setRefreshing(true);
    try {
      const res = await api.get('/complaints', {
        params: { filter, category: category || undefined, search: debounced || undefined, page: nextPage, limit: 20 },
      });
      if (rid !== requestId.current) return; // a newer filter was picked meanwhile
      setItems(prev => (nextPage === 1 ? res.data.items : [...prev, ...res.data.items]));
      setTotal(res.data.total);
      setPage(nextPage);
      setHasMore(res.data.has_more);
      if (filter === 'overdue' && !category && !debounced) setOverdueBadge(res.data.total);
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
  }, [filter, category, debounced, toast]);

  useEffect(() => { load(1, 'first'); }, [load]);

  const onEscalated = (updated: ComplaintItem) => {
    setItems(prev => prev.map(c => (c._id === updated._id ? updated : c)));
  };

  const header = (
    <View>
      <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.title}>Complaints</Text>
        <Text style={styles.count}>{loading ? ' ' : `${total} ${total === 1 ? 'complaint' : 'complaints'}`}</Text>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={C.faint} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search by title, place or ID"
          placeholderTextColor={C.faint}
          returnKeyType="search"
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} hitSlop={8}><Ionicons name="close-circle" size={18} color={C.faint} /></Pressable>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {FILTERS.map(f => (
          <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[styles.chip, filter === f.key && styles.chipOn]}>
            <Text style={[styles.chipText, filter === f.key && { color: '#FFFFFF' }]}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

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
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <FlatList
        data={loading ? [] : items}
        keyExtractor={c => c._id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
            <ComplaintCard
              item={item}
              showStatus={filter === 'all' || filter === 'resolved'}
              onPress={() => router.push(`/complaint/${item._id}`)}
              onEscalate={() => setEscalating(item)}
            />
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={C.teal} style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.empty}>
              <Ionicons name="file-tray-outline" size={36} color={C.faint} />
              <Text style={styles.emptyText}>No complaints here.</Text>
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={C.teal} style={{ marginVertical: 16 }} /> : undefined}
        onEndReached={() => { if (hasMore && !loadingMore && !loading) load(page + 1, 'more'); }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(1, 'pull')} tintColor={C.teal} colors={[C.teal]} />}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        keyboardShouldPersistTaps="handled"
      />
      <EscalateSheet complaint={escalating} onClose={() => setEscalating(null)} onDone={onEscalated} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontSize: 26, fontWeight: '800', color: C.ink },
  count: { fontSize: 13, color: C.muted, fontWeight: '600' },
  searchBox: {
    marginHorizontal: 16, marginTop: 14, height: 46, borderRadius: 14, backgroundColor: C.card,
    borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  chips: { paddingHorizontal: 16, gap: 8, paddingVertical: 14 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { fontSize: 13.5, fontWeight: '700', color: C.ink2 },
  categoryRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginBottom: 12,
    backgroundColor: C.tealSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
  },
  categoryText: { fontSize: 13.5, fontWeight: '700', color: C.teal },
  clear: { fontSize: 13, fontWeight: '700', color: C.teal },
  empty: { alignItems: 'center', marginTop: 50, gap: 8 },
  emptyText: { fontSize: 14.5, color: C.muted },
});
