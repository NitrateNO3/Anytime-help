// My channel: what residents see on the official's page.
// Header (followers, posts, share), a quick composer (text, Photo, Ask
// residents), the post pinned for residents, tabs All / Updates / Photos /
// Polls, then the posts with likes, hearts, "seen" and poll results.
// Each post's menu pins it for residents or deletes it.
// Tap like / heart to react, tap a poll answer to vote (tap another to change),
// tap a photo to open it. While the tab is open, counts refresh on their own.
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Linking, Modal, Pressable, RefreshControl, Share, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../../lib/api';
import { compact, timeAgo } from '../../lib/format';
import { canAct, getSavedProfile, type RepProfile } from '../../lib/session';
import type { Post, PostCounts } from '../../lib/types';
import { C, radius, shadow, TAB_BAR_SPACE } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import PhotoViewer from '../../components/PhotoViewer';
import { useAppAlert } from '../../components/AppAlert';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'updates', label: 'Updates' },
  { key: 'photos', label: 'Photos' },
  { key: 'polls', label: 'Polls' },
] as const;
type TabKey = typeof TABS[number]['key'];

const KIND_LABEL: Record<string, string> = { update: 'Update', notice: 'Notice', event: 'Event', poll: 'Poll' };
const REFRESH_MS = 15000;

type Reaction = 'like' | 'love';

// A tap shows at once; these work out the new counts locally
const withReaction = (p: Post, type: Reaction, on: boolean): Post => {
  const mine = p.my_reactions || [];
  if (mine.includes(type) === on) return p;
  const r = p.reactions || { like: p.likes, love: 0 };
  const reactions = { ...r, [type]: Math.max(0, r[type] + (on ? 1 : -1)) };
  return {
    ...p,
    reactions,
    likes: reactions.like + reactions.love,
    my_reactions: on ? [...mine, type] : mine.filter(x => x !== type),
  };
};

const withVote = (p: Post, option: number): Post => {
  if (!p.poll) return p;
  const prev = p.poll.my_vote ?? -1;
  if (prev === option) return p;
  const options = p.poll.options.map((op, i) => ({
    ...op,
    votes: Math.max(0, op.votes + (i === option ? 1 : 0) - (i === prev ? 1 : 0)),
  }));
  return { ...p, poll: { options, total: p.poll.total + (prev >= 0 ? 0 : 1), my_vote: option } };
};

const typeOf = (p: Post) => (p.kind === 'poll' ? 'Poll' : p.image_url ? 'Photo' : KIND_LABEL[p.kind] || 'Update');

export default function ChannelScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast, confirm } = useAppAlert();
  const [me, setMe] = useState<RepProfile | null>(null);
  const [tab, setTab] = useState<TabKey>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [pinned, setPinned] = useState<Post | null>(null);
  const [counts, setCounts] = useState<PostCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [menuFor, setMenuFor] = useState<Post | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const requestId = useRef(0);
  // Taps not yet confirmed by the server: a quiet refresh must not undo them
  const pending = useRef(0);
  const pages = useRef(1);

  const load = useCallback(async (mode: 'first' | 'pull' | 'more' | 'quiet', before?: string) => {
    if (mode === 'quiet' && (pending.current > 0 || pages.current > 1)) return;
    const rid = ++requestId.current;
    if (mode === 'pull') setRefreshing(true);
    if (mode === 'more') setLoadingMore(true);
    try {
      const res = await api.get('/posts', { params: { type: tab, ...(before ? { before } : {}) } });
      if (rid !== requestId.current || (mode === 'quiet' && pending.current > 0)) return;
      pages.current = mode === 'more' ? pages.current + 1 : 1;
      setPosts(prev => (mode === 'more' ? [...prev, ...res.data.posts] : res.data.posts));
      setHasMore(res.data.has_more);
      if (mode !== 'more') {
        setCounts(res.data.counts || null);
        setPinned(res.data.pinned || null);
      }
    } catch (err: any) {
      if (rid === requestId.current && mode !== 'quiet' && err?.response?.status !== 401) toast(friendlyError(err, 'Could not load your posts.'), 'error');
    } finally {
      if (rid === requestId.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [tab, toast]);

  // Runs on focus and again when the tab changes (load changes with it)
  useFocusEffect(useCallback(() => {
    getSavedProfile().then(setMe);
    load('first');
    // Residents' votes, likes and views come in while the tab is open
    const timer = setInterval(() => load('quiet'), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]));

  const updatePost = (id: string, fn: (p: Post) => Post) => {
    setPosts(prev => prev.map(p => (p._id === id ? fn(p) : p)));
    setPinned(prev => (prev && prev._id === id ? fn(prev) : prev));
  };

  // Server answer for one post (keeps the pinned flag the list already knows)
  const applyServer = (id: string, server: Post) => updatePost(id, p => ({ ...server, pinned: p.pinned }));

  const react = async (p: Post, type: Reaction) => {
    const on = !(p.my_reactions || []).includes(type);
    updatePost(p._id, x => withReaction(x, type, on));
    pending.current += 1;
    try {
      const res = await api.post<Post>(`/posts/${p._id}/react`, { type, on });
      if (pending.current === 1) applyServer(p._id, res.data);
    } catch (err) {
      updatePost(p._id, x => withReaction(x, type, !on));
      toast(friendlyError(err, 'Could not save. Please try again.'), 'error');
    } finally {
      pending.current -= 1;
    }
  };

  const vote = async (p: Post, option: number) => {
    if (!p.poll || p.poll.my_vote === option) return;
    const before = p;
    updatePost(p._id, x => withVote(x, option));
    pending.current += 1;
    try {
      const res = await api.post<Post>(`/posts/${p._id}/vote`, { option });
      if (pending.current === 1) applyServer(p._id, res.data);
    } catch (err) {
      updatePost(p._id, () => before);
      toast(friendlyError(err, 'Could not save your vote. Please try again.'), 'error');
    } finally {
      pending.current -= 1;
    }
  };

  const allowed = canAct(me);

  const postDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    setPosting(true);
    try {
      const form = new FormData();
      form.append('text', text);
      form.append('kind', 'update');
      await api.post('/posts', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      setDraft('');
      toast('Update posted');
      load('first');
    } catch (err) {
      toast(friendlyError(err, 'Could not post. Please try again.'), 'error');
    } finally {
      setPosting(false);
    }
  };

  const remove = async (p: Post) => {
    const ok = await confirm({ title: 'Delete this post?', message: 'Residents will no longer see it.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try {
      await api.delete(`/posts/${p._id}`);
      setPosts(prev => prev.filter(x => x._id !== p._id));
      if (pinned?._id === p._id) setPinned(null);
      toast('Post deleted');
      load('first');
    } catch (err) {
      toast(friendlyError(err, 'Could not delete the post.'), 'error');
    }
  };

  const pin = async (p: Post) => {
    try {
      await api.put(`/posts/${p._id}/pin`);
      toast('Pinned for residents');
      load('first');
    } catch (err) {
      toast(friendlyError(err, 'Could not pin the post.'), 'error');
    }
  };

  const unpin = async () => {
    try {
      await api.delete('/posts/pin');
      setPinned(null);
      setPosts(prev => prev.map(x => ({ ...x, pinned: false })));
      toast('Unpinned');
    } catch (err) {
      toast(friendlyError(err, 'Could not unpin the post.'), 'error');
    }
  };

  const changePin = async () => {
    const ok = await confirm({
      title: 'Change the pinned post?',
      message: 'This removes the pin. To pin another post, open its menu and choose "Pin for residents".',
      confirmText: 'Remove pin',
    });
    if (ok) unpin();
  };

  const shareChannel = () => {
    if (!me) return;
    const who = [me.name, me.designation, me.ward ? `Ward ${me.ward}` : ''].filter(Boolean).join(', ');
    Share.share({ message: `Follow ${who} on the AnytimeHelp app for ward updates, notices and polls.` }).catch(() => {});
  };

  const meta = `Public · ${compact(me?.followers_count || 0)} followers · ${counts?.all ?? posts.length} posts`;

  const header = (
    <View>
      <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
        <Avatar uri={me?.photo} name={me?.name} size={44} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text style={styles.title}>My channel</Text>
            {me?.verified ? <Ionicons name="checkmark-circle" size={17} color={C.verified} /> : null}
          </View>
          <Text style={styles.sub} numberOfLines={1}>{meta}</Text>
        </View>
        <Pressable style={styles.roundBtn} onPress={shareChannel} accessibilityLabel="Share your channel">
          <Ionicons name="paper-plane-outline" size={18} color={C.ink} />
        </Pressable>
      </View>

      {allowed ? (
        <View style={styles.composer}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Avatar uri={me?.photo} name={me?.name} size={36} />
            <TextInput
              style={styles.composerInput}
              value={draft}
              onChangeText={setDraft}
              placeholder={`Share an update with ${me?.ward ? `Ward ${me.ward}` : 'your ward'}...`}
              placeholderTextColor={C.faint}
              multiline
              maxLength={3000}
            />
          </View>
          <View style={styles.composerRow}>
            <Pressable style={styles.toolBtn} onPress={() => router.push({ pathname: '/compose', params: { kind: 'update', photo: '1', text: draft } })}>
              <Ionicons name="image-outline" size={16} color={C.ink2} />
              <Text style={styles.toolText}>Photo</Text>
            </Pressable>
            <Pressable style={styles.toolBtn} onPress={() => router.push({ pathname: '/compose', params: { kind: 'poll', text: draft } })}>
              <Ionicons name="stats-chart-outline" size={15} color={C.ink2} />
              <Text style={styles.toolText}>Ask residents</Text>
            </Pressable>
            <Pressable
              style={[styles.postBtn, (!draft.trim() || posting) && { opacity: 0.45 }]}
              onPress={postDraft}
              disabled={!draft.trim() || posting}
            >
              {posting ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.postText}>Post</Text>}
            </Pressable>
          </View>
        </View>
      ) : null}

      {pinned ? (
        <View style={styles.pinned}>
          <View style={styles.pinIcon}><Ionicons name="pin-outline" size={17} color="#B45309" /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.pinLabel}>PINNED FOR RESIDENTS</Text>
            <Text style={styles.pinText} numberOfLines={1}>{pinned.text || typeOf(pinned)}</Text>
            <Text style={styles.pinMeta}>{timeAgo(pinned.createdAt)} · {compact(pinned.seen)} views</Text>
          </View>
          {allowed ? (
            <Pressable onPress={changePin} hitSlop={8}><Text style={styles.pinChange}>Change</Text></Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.tabs}>
        {TABS.map(t => {
          const on = tab === t.key;
          const n = counts?.[t.key];
          return (
            <Pressable key={t.key} onPress={() => { if (!on) { setLoading(true); setTab(t.key); } }} style={[styles.tab, on && styles.tabOn]}>
              <Text style={[styles.tabText, on && styles.tabTextOn]}>
                {t.label}{n !== undefined ? <Text style={styles.tabCount}>{`  ${n}`}</Text> : null}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const renderPost = ({ item: p }: { item: Post }) => (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Avatar uri={me?.photo} name={me?.name} size={36} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={styles.author} numberOfLines={1}>{me?.name || ' '}</Text>
            {me?.verified ? <Ionicons name="checkmark-circle" size={14} color={C.verified} /> : null}
          </View>
          <Text style={styles.when}>{timeAgo(p.createdAt)} · {typeOf(p)}{p.pinned ? ' · Pinned' : ''}</Text>
        </View>
        {allowed ? (
          <Pressable onPress={() => setMenuFor(p)} hitSlop={8} style={styles.menuBtn} accessibilityLabel="Post options">
            <Ionicons name="ellipsis-horizontal" size={16} color={C.muted} />
          </Pressable>
        ) : null}
      </View>

      {p.image_url ? (
        <Pressable style={styles.photo} onPress={() => setViewing(p.image_url)} accessibilityLabel="Open photo">
          <Image source={{ uri: p.image_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
        </Pressable>
      ) : null}
      {p.text ? <Text style={[styles.text, p.kind === 'poll' && { fontWeight: '600' }]}>{p.text}</Text> : null}

      {p.kind === 'poll' && p.poll ? (
        <View style={{ gap: 8, marginTop: 12 }}>
          {p.poll.options.map((op, i) => {
            const pct = p.poll!.total ? Math.round((op.votes / p.poll!.total) * 100) : 0;
            const lead = p.poll!.total > 0 && op.votes === Math.max(...p.poll!.options.map(o => o.votes));
            const mine = p.poll!.my_vote === i;
            return (
              <Pressable
                key={i}
                style={({ pressed }) => [styles.pollBar, mine && styles.pollBarMine, pressed && { opacity: 0.8 }]}
                onPress={() => (allowed ? vote(p, i) : undefined)}
                disabled={!allowed}
                accessibilityLabel={`Vote ${op.text}`}
              >
                <View style={[styles.pollFill, { width: `${pct}%` }, lead && { backgroundColor: '#C8EBDF' }]} />
                {mine ? <Ionicons name="checkmark-circle" size={16} color={C.teal} style={{ marginRight: 6 }} /> : null}
                <Text style={[styles.pollText, lead && { color: C.teal }]} numberOfLines={1}>{op.text}</Text>
                <Text style={[styles.pollPct, lead && { color: C.teal }]}>{pct}%</Text>
              </Pressable>
            );
          })}
          <Text style={styles.pollVotes}>
            {p.poll.total} {p.poll.total === 1 ? 'vote' : 'votes'}
            {allowed ? ((p.poll.my_vote ?? -1) >= 0 ? ' · Tap another answer to change your vote' : ' · Tap an answer to vote') : ''}
          </Text>
        </View>
      ) : null}

      {p.media ? (
        <Pressable style={styles.media} onPress={() => Linking.openURL(p.media!.url).catch(() => {})}>
          <Ionicons name={p.media.type === 'video' ? 'videocam-outline' : 'mic-outline'} size={16} color={C.teal} />
          <Text style={styles.mediaText}>{p.media.type === 'video' ? 'Play video' : 'Play voice message'}</Text>
        </Pressable>
      ) : null}

      <View style={styles.footer}>
        {([
          { type: 'like' as const, on: 'thumbs-up' as const, off: 'thumbs-up-outline' as const, color: '#2563EB', tint: '#EFF6FF', n: p.reactions?.like ?? p.likes },
          { type: 'love' as const, on: 'heart' as const, off: 'heart-outline' as const, color: '#E11D48', tint: '#FFF1F2', n: p.reactions?.love ?? 0 },
        ]).map(r => {
          const active = (p.my_reactions || []).includes(r.type);
          return (
            <Pressable
              key={r.type}
              onPress={() => (allowed ? react(p, r.type) : undefined)}
              disabled={!allowed}
              hitSlop={6}
              style={({ pressed }) => [styles.react, active && { backgroundColor: r.tint, borderColor: r.color }, pressed && { transform: [{ scale: 0.94 }] }]}
              accessibilityLabel={r.type === 'like' ? 'Like' : 'Heart'}
            >
              <Ionicons name={active ? r.on : r.off} size={15} color={active ? r.color : C.ink2} />
              <Text style={[styles.reactText, active && { color: r.color }]}>{compact(r.n)}</Text>
            </Pressable>
          );
        })}
        <Text style={styles.seen}>{compact(p.seen)} seen</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <FlatList
        data={loading ? [] : posts}
        keyExtractor={p => p._id}
        ListHeaderComponent={header}
        renderItem={renderPost}
        ListEmptyComponent={
          loading ? <ActivityIndicator color={C.teal} style={{ marginTop: 40 }} /> : (
            <View style={styles.empty}>
              <Ionicons name="radio-outline" size={32} color={C.faint} />
              <Text style={styles.emptyText}>{tab === 'all' ? 'You have not posted anything yet.' : 'Nothing here yet.'}</Text>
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
        keyboardShouldPersistTaps="handled"
      />

      <PhotoViewer visible={!!viewing} uri={viewing} onClose={() => setViewing(null)} />

      {/* Post menu */}
      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuFor(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.handle} />
            {menuFor?.pinned ? (
              <Pressable style={styles.sheetRow} onPress={() => { setMenuFor(null); unpin(); }}>
                <Ionicons name="pin-outline" size={20} color={C.ink2} />
                <Text style={styles.sheetText}>Unpin</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.sheetRow} onPress={() => { const p = menuFor; setMenuFor(null); if (p) pin(p); }}>
                <Ionicons name="pin-outline" size={20} color={C.ink2} />
                <Text style={styles.sheetText}>Pin for residents</Text>
              </Pressable>
            )}
            <Pressable style={styles.sheetRow} onPress={() => { const p = menuFor; setMenuFor(null); if (p) remove(p); }}>
              <Ionicons name="trash-outline" size={20} color={C.red} />
              <Text style={[styles.sheetText, { color: C.red }]}>Delete post</Text>
            </Pressable>
            <Pressable style={styles.cancel} onPress={() => setMenuFor(null)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginBottom: 14 },
  title: { fontSize: 21, fontWeight: '800', color: C.ink },
  sub: { fontSize: 12.5, color: C.muted, marginTop: 2 },
  roundBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center',
  },
  composer: {
    marginHorizontal: 16, backgroundColor: C.card, borderRadius: radius.card, padding: 12,
    borderWidth: 1, borderColor: C.line, ...shadow,
  },
  composerInput: { flex: 1, minHeight: 38, maxHeight: 140, fontSize: 15, color: C.ink, paddingTop: 8, paddingBottom: 6 },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  toolBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 12, borderRadius: 10,
    borderWidth: 1, borderColor: C.line, backgroundColor: '#FFFFFF',
  },
  toolText: { fontSize: 13, fontWeight: '700', color: C.ink2 },
  postBtn: { marginLeft: 'auto', height: 36, minWidth: 64, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
  postText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  pinned: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 12, padding: 12,
    borderRadius: 16, backgroundColor: '#FFF8EC', borderWidth: 1, borderColor: '#FBE3BF',
  },
  pinIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FDEBD0', alignItems: 'center', justifyContent: 'center' },
  pinLabel: { fontSize: 10.5, fontWeight: '800', color: '#C2410C', letterSpacing: 0.6 },
  pinText: { fontSize: 14, fontWeight: '800', color: C.ink, marginTop: 2 },
  pinMeta: { fontSize: 12, color: C.muted, marginTop: 1 },
  pinChange: { fontSize: 13, fontWeight: '700', color: C.orangeText },
  tabs: {
    flexDirection: 'row', marginHorizontal: 16, marginTop: 14, marginBottom: 12, padding: 4,
    borderRadius: 14, backgroundColor: '#E6EDED',
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 11 },
  tabOn: { backgroundColor: C.card },
  tabText: { fontSize: 12.5, fontWeight: '600', color: C.muted },
  tabTextOn: { color: C.ink, fontWeight: '800' },
  tabCount: { fontSize: 11.5, fontWeight: '600', color: C.faint },
  card: {
    marginHorizontal: 16, marginBottom: 12, backgroundColor: C.card, borderRadius: radius.card, padding: 14,
    borderWidth: 1, borderColor: C.line, ...shadow,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center' },
  author: { fontSize: 14.5, fontWeight: '800', color: C.ink, flexShrink: 1 },
  when: { fontSize: 12, color: C.faint, marginTop: 1 },
  menuBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#F1F5F5', alignItems: 'center', justifyContent: 'center' },
  photo: { marginTop: 12, height: 200, borderRadius: 14, overflow: 'hidden', backgroundColor: '#EEF2F4' },
  text: { fontSize: 14.5, color: C.ink2, lineHeight: 21, marginTop: 10 },
  pollBar: {
    height: 40, borderRadius: 10, backgroundColor: '#F1F5F5', overflow: 'hidden',
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: 'transparent',
  },
  pollBarMine: { borderColor: C.tealLine },
  pollFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#E2E8EA' },
  pollText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: C.ink2 },
  pollPct: { fontSize: 13, fontWeight: '800', color: C.ink2 },
  pollVotes: { fontSize: 12, color: C.muted },
  media: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10,
    backgroundColor: C.tealSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10,
  },
  mediaText: { fontSize: 13, fontWeight: '700', color: C.teal },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  react: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 6,
    borderRadius: 16, backgroundColor: '#F4F7F7', borderWidth: 1, borderColor: 'transparent',
  },
  reactText: { fontSize: 12.5, fontWeight: '700', color: C.ink2 },
  seen: { marginLeft: 'auto', fontSize: 12, color: C.muted },
  empty: { alignItems: 'center', marginTop: 40, gap: 8 },
  emptyText: { fontSize: 14, color: C.muted },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 10 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 6 },
  sheetText: { fontSize: 15.5, fontWeight: '600', color: C.ink },
  cancel: { marginTop: 6, height: 48, borderRadius: 14, backgroundColor: '#F1F5F5', alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '700', color: C.ink2 },
});
