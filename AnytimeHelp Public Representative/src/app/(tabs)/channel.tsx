// My channel: everything this official has posted (updates and announcements),
// with "Seen by" and likes. Same posts residents see on the official's page.
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { dateTime, fullNumber } from '../../lib/format';
import type { Post } from '../../lib/types';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import { useAppAlert } from '../../components/AppAlert';

const TAG: Record<string, { label: string; color: string; bg: string }> = {
  update: { label: 'UPDATE', color: C.teal, bg: C.tealSoft },
  notice: { label: 'NOTICE', color: C.blue, bg: C.blueSoft },
  event: { label: 'EVENT', color: C.greenText, bg: C.greenSoft },
};

export default function ChannelScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast, confirm } = useAppAlert();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async (mode: 'first' | 'pull' | 'more', before?: string) => {
    if (busy.current) return;
    busy.current = true;
    if (mode === 'pull') setRefreshing(true);
    if (mode === 'more') setLoadingMore(true);
    try {
      const res = await api.get('/posts', { params: before ? { before } : {} });
      setPosts(prev => (mode === 'more' ? [...prev, ...res.data.posts] : res.data.posts));
      setHasMore(res.data.has_more);
    } catch (err: any) {
      if (err?.response?.status !== 401) toast(friendlyError(err, 'Could not load your posts.'), 'error');
    } finally {
      busy.current = false;
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [toast]);

  useFocusEffect(useCallback(() => { load('first'); }, [load]));

  const remove = async (p: Post) => {
    const ok = await confirm({ title: 'Delete this post?', message: 'Residents will no longer see it.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try {
      await api.delete(`/posts/${p._id}`);
      setPosts(prev => prev.filter(x => x._id !== p._id));
      toast('Post deleted');
    } catch (err) {
      toast(friendlyError(err, 'Could not delete the post.'), 'error');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <FlatList
        data={posts}
        keyExtractor={p => p._id}
        ListHeaderComponent={
          <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>My channel</Text>
              <Text style={styles.sub}>Your updates and announcements</Text>
            </View>
            <Pressable style={styles.newBtn} onPress={() => router.push({ pathname: '/compose', params: { kind: 'update' } })}>
              <Ionicons name="add" size={19} color="#FFFFFF" />
              <Text style={styles.newText}>New</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item: p }) => {
          const tag = TAG[p.kind] || TAG.update;
          return (
            <View style={styles.card}>
              <View style={styles.meta}>
                <View style={[styles.tag, { backgroundColor: tag.bg }]}><Text style={[styles.tagText, { color: tag.color }]}>{tag.label}</Text></View>
                <Text style={styles.when}>{dateTime(p.createdAt)}</Text>
                <Pressable onPress={() => remove(p)} hitSlop={10} style={{ marginLeft: 'auto' }} accessibilityLabel="Delete post">
                  <Ionicons name="trash-outline" size={18} color={C.faint} />
                </Pressable>
              </View>
              {p.text ? <Text style={styles.text}>{p.text}</Text> : null}
              {p.image_url ? (
                <View style={styles.photo}><Image source={{ uri: p.image_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" /></View>
              ) : null}
              {p.media ? (
                <Pressable style={styles.media} onPress={() => Linking.openURL(p.media!.url).catch(() => {})}>
                  <Ionicons name={p.media.type === 'video' ? 'videocam-outline' : 'mic-outline'} size={17} color={C.teal} />
                  <Text style={styles.mediaText}>{p.media.type === 'video' ? 'Play video' : 'Play voice message'}</Text>
                </Pressable>
              ) : null}
              <View style={styles.footer}>
                <Ionicons name="eye-outline" size={14} color={C.muted} />
                <Text style={styles.footText}>Seen by {fullNumber(p.seen)} of {fullNumber(p.audience)}</Text>
                <Ionicons name="heart-outline" size={14} color={C.muted} style={{ marginLeft: 14 }} />
                <Text style={styles.footText}>{fullNumber(p.likes)}</Text>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? <ActivityIndicator color={C.teal} style={{ marginTop: 40 }} /> : (
            <View style={styles.empty}>
              <Ionicons name="radio-outline" size={36} color={C.faint} />
              <Text style={styles.emptyText}>You have not posted anything yet.</Text>
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={C.teal} style={{ marginVertical: 16 }} /> : undefined}
        onEndReached={() => {
          if (hasMore && !loadingMore && posts.length) load('more', posts[posts.length - 1].createdAt);
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('pull')} tintColor={C.teal} colors={[C.teal]} />}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginBottom: 14 },
  title: { fontSize: 26, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13, color: C.muted, marginTop: 2 },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.teal, paddingHorizontal: 14, height: 38, borderRadius: 19 },
  newText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  card: {
    marginHorizontal: 16, marginBottom: 12, backgroundColor: C.card, borderRadius: radius.card, padding: 14,
    borderWidth: 1, borderColor: C.line, ...shadow,
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  tagText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5 },
  when: { fontSize: 12, color: C.faint },
  text: { fontSize: 15, color: C.ink, lineHeight: 22, marginTop: 8 },
  photo: { marginTop: 10, height: 200, borderRadius: 12, overflow: 'hidden', backgroundColor: '#EEF2F4' },
  media: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10,
    backgroundColor: C.tealSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
  },
  mediaText: { fontSize: 13.5, fontWeight: '700', color: C.teal },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 },
  footText: { fontSize: 12.5, color: C.muted },
  empty: { alignItems: 'center', marginTop: 50, gap: 8 },
  emptyText: { fontSize: 14.5, color: C.muted },
});
