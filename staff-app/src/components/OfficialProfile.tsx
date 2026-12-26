import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, ActivityIndicator, Share, Platform, RefreshControl, TextInput, KeyboardAvoidingView, Keyboard, Animated, Pressable, BackHandler } from 'react-native';
import { AppAlert } from './AppAlert';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import ChannelComposer, { ChannelLocalMedia } from './ChannelComposer';
import { VoiceNotePlayer, VideoTile, VideoViewer, ImageViewer, pauseVoiceNotes } from './chat/ChatMedia';
import OfficialInfo from './OfficialInfo';
import { ChannelInfoMedia } from './ChannelInfo';
import VerifiedBadge from './VerifiedBadge';
import ProfileAvatar from './ProfileAvatar';
import { useTabBarBottom, useTabBarSpace } from './GlassTabBar';

const API_URL = 'https://api.anytimehelp.co.in/api';

type ReactionType = 'like' | 'love';

// Bar height + gap kept free above the floating tab bar for the composer
const TAB_BAR_HEIGHT_AND_GAP = 72;

interface OfficialPost {
  _id: string;
  text: string;
  image_url: string;
  // Short video or voice note
  media?: { url: string; type: 'video' | 'audio'; mime?: string; duration?: number };
  // "Ask residents" poll from the Public Representative app
  kind?: string;
  poll?: { options: { text: string; votes: number }[]; total: number; my_vote: number };
  createdAt: string;
  counts: Record<ReactionType, number>;
  my_reactions: ReactionType[];
}

// Poll: tap an answer to vote (tap another to change it); results show after voting
function PollBox({ post, onVote }: { post: OfficialPost; onVote: (option: number) => void }) {
  const poll = post.poll!;
  const voted = poll.my_vote >= 0;
  return (
    <View style={styles.poll}>
      {poll.options.map((op, i) => {
        const pct = poll.total ? Math.round((op.votes / poll.total) * 100) : 0;
        const mine = poll.my_vote === i;
        return (
          <Pressable key={i} onPress={() => onVote(i)} style={[styles.pollOption, mine && styles.pollOptionMine]}>
            {voted ? <View style={[styles.pollFill, { width: `${pct}%` }, mine && { backgroundColor: '#BBF7D0' }]} /> : null}
            <View style={styles.pollRow}>
              {mine ? <Ionicons name="checkmark-circle" size={16} color="#15803D" /> : null}
              <Text style={[styles.pollText, mine && { color: '#14532D' }]} numberOfLines={2}>{op.text}</Text>
              {voted ? <Text style={styles.pollPct}>{pct}%</Text> : null}
            </View>
          </Pressable>
        );
      })}
      <Text style={styles.pollFoot}>
        {voted ? `${poll.total} ${poll.total === 1 ? 'vote' : 'votes'} · Tap another answer to change` : 'Tap an answer to vote'}
      </Text>
    </View>
  );
}

export interface OfficialProfileData {
  _id: string;
  name: string;
  designation: string;
  ward: string;
  bio?: string;
  verified: boolean;
  followers_count: number;
  is_following: boolean;
  is_mine?: boolean;
  photo?: string;
}

interface Props {
  official: OfficialProfileData;
  initials: string;
  avatarBg: string;
  avatarFg: string;
  metaText: string;
  followLoading: boolean;
  hasTabBar?: boolean; // false on the staff screen (no floating tab bar)
  refreshTick: number; // bumped by the parent when a live post change arrives
  liveReaction: { postId: string; counts: Partial<Record<ReactionType, number>>; at: number } | null;
  onBack: () => void;
  onToggleFollow: () => void;
}

const REACTION_ICONS: { type: ReactionType; icon: string; activeIcon: string; color: string; tint: string }[] = [
  { type: 'like', icon: 'thumbs-up-outline', activeIcon: 'thumbs-up', color: '#2563EB', tint: '#EFF6FF' },
  { type: 'love', icon: 'heart-outline', activeIcon: 'heart', color: '#E11D48', tint: '#FFF1F2' },
];

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'TODAY';
  if (d.toDateString() === yest.toDateString()) return 'YESTERDAY';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' }).toUpperCase();
};

const timeAgo = (iso: string) => {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

// Like / heart button: flips instantly with a small bounce
function ReactionButton({ config, active, count, onPress }: {
  config: typeof REACTION_ICONS[number];
  active: boolean;
  count: number;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const handlePress = () => {
    scale.setValue(0.75);
    Animated.spring(scale, { toValue: 1, friction: 3, tension: 220, useNativeDriver: true }).start();
    onPress();
  };
  return (
    <Pressable
      onPress={handlePress}
      hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
      style={[styles.reactPill, active && { borderColor: config.color, backgroundColor: config.tint }]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={(active ? config.activeIcon : config.icon) as any} size={18} color={active ? config.color : '#334155'} />
      </Animated.View>
      <Text style={[styles.reactCount, active && { color: config.color }]}>{count}</Text>
    </Pressable>
  );
}

// Post body: double-tap anywhere on it to heart it (with a pop), like Instagram / X
function PostCard({ post, onDoubleTap, onOpenVideo, onOpenImage, onVote, pinned }: {
  post: OfficialPost;
  onDoubleTap: () => void;
  onOpenVideo: (uri: string) => void;
  onOpenImage: (uri: string) => void;
  onVote: (postId: string, option: number) => void;
  pinned?: boolean;
}) {
  const lastTap = useRef(0);
  const pop = useRef(new Animated.Value(0)).current;
  // A single tap on the photo opens it, once it is clear no second tap follows
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (openTimer.current) clearTimeout(openTimer.current); }, []);

  const handlePress = (onPhoto = false) => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null; }
      lastTap.current = 0;
      onDoubleTap();
      pop.setValue(0);
      Animated.sequence([
        Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
        Animated.timing(pop, { toValue: 0, duration: 250, delay: 350, useNativeDriver: true }),
      ]).start();
    } else {
      lastTap.current = now;
      if (onPhoto && post.image_url) {
        openTimer.current = setTimeout(() => { openTimer.current = null; onOpenImage(post.image_url); }, 300);
      }
    }
  };

  return (
    <Pressable onPress={() => handlePress()} style={[styles.card, pinned && styles.cardPinned]}>
      {pinned ? (
        <View style={styles.pinnedTag}>
          <Ionicons name="pin" size={12} color="#B45309" />
          <Text style={styles.pinnedText}>PINNED</Text>
        </View>
      ) : null}
      {!!post.image_url && (
        <Pressable onPress={() => handlePress(true)} accessibilityLabel="Open photo">
          <Image source={{ uri: post.image_url }} style={styles.cardImage} resizeMode="cover" />
        </Pressable>
      )}
      {post.media?.type === 'video' && (
        <View style={styles.cardMedia}>
          <VideoTile duration={post.media.duration} isMe={false} onPress={() => { pauseVoiceNotes(); onOpenVideo(post.media!.url); }} />
        </View>
      )}
      {post.media?.type === 'audio' && (
        <View style={styles.cardMedia}>
          <VoiceNotePlayer uri={post.media.url} duration={post.media.duration} isMe={false} />
        </View>
      )}
      {!!post.text && <Text style={[styles.cardText, post.kind === 'poll' && { fontWeight: '700' }]}>{post.text}</Text>}
      {post.kind === 'poll' && post.poll ? <PollBox post={post} onVote={(i) => onVote(post._id, i)} /> : null}
      <Text style={styles.cardTime}>{timeAgo(post.createdAt)}</Text>
      <Animated.View
        pointerEvents="none"
        style={[styles.popHeart, {
          opacity: pop,
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.15] }) }],
        }]}
      >
        <Ionicons name="heart" size={84} color="#E11D48" />
      </Animated.View>
    </Pressable>
  );
}

export default function OfficialProfile({
  official, initials, avatarBg, avatarFg, metaText, followLoading, refreshTick, liveReaction, onBack, onToggleFollow, hasTabBar = true,
}: Props) {
  // Space for the floating tab bar (follows the phone's navigation bar)
  const tabBarBottom = useTabBarBottom();
  const tabBarSpace = useTabBarSpace();
  // Height of the floating glass composer; the posts scroll behind it
  const [composerHeight, setComposerHeight] = useState(66);
  const [posts, setPosts] = useState<OfficialPost[]>([]);
  const [pinned, setPinned] = useState<OfficialPost | null>(null);

  // Poll vote: shown at once, then confirmed by the server
  const vote = useCallback(async (postId: string, option: number) => {
    const apply = (p: OfficialPost) => {
      if (p._id !== postId || !p.poll || p.poll.my_vote === option) return p;
      const options = p.poll.options.map((op, i) => ({
        ...op,
        votes: op.votes + (i === option ? 1 : 0) - (i === p.poll!.my_vote ? 1 : 0),
      }));
      return { ...p, poll: { options, total: p.poll.total + (p.poll.my_vote >= 0 ? 0 : 1), my_vote: option } };
    };
    setPosts(prev => prev.map(apply));
    setPinned(prev => (prev ? apply(prev) : prev));
    try {
      const res = await axios.post(`${API_URL}/officials/posts/${postId}/vote`, { option });
      if (res.data?.poll) {
        const fix = (p: OfficialPost) => (p._id === postId ? { ...p, poll: res.data.poll } : p);
        setPosts(prev => prev.map(fix));
        setPinned(prev => (prev ? fix(prev) : prev));
      }
    } catch (err) {
      console.log('Poll vote failed:', err);
      AppAlert.alert('Could not save your answer', 'Please try again.');
    }
  }, []);
  // Photos and videos from the loaded posts (newest first), for the info page
  const infoMedia = useMemo<ChannelInfoMedia[]>(() => {
    const out: ChannelInfoMedia[] = [];
    for (const p of posts) {
      if (p.image_url) out.push({ id: `${p._id}-img`, type: 'image', url: p.image_url });
      if (p.media?.type === 'video' && p.media.url) out.push({ id: `${p._id}-vid`, type: 'video', url: p.media.url });
    }
    return out;
  }, [posts]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Composer: only for the official themself (login number matches) or Super Admin
  const [canPost, setCanPost] = useState(false);
  const [requiresFollow, setRequiresFollow] = useState(false);
  const [draft, setDraft] = useState('');
  // Full-screen video from a post
  const [viewerVideo, setViewerVideo] = useState<string | null>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  // Official info page (tap the photo / name in the header)
  const [showInfo, setShowInfo] = useState(false);
  useEffect(() => { setShowInfo(false); }, [official._id]);
  // Android back closes the info page first (added last, so it runs before the screen's own)
  useEffect(() => {
    if (!showInfo) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setShowInfo(false); return true; });
    return () => sub.remove();
  }, [showInfo]);

  // The floating tab bar hides while the keyboard is open, so only leave room for it otherwise
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'more' = 'initial') => {
    if (mode === 'more') setLoadingMore(true);
    try {
      const before = mode === 'more' && posts.length ? `&before=${encodeURIComponent(posts[posts.length - 1].createdAt)}` : '';
      const res = await axios.get(`${API_URL}/officials/${official._id}/posts?limit=20${before}`);
      const list: OfficialPost[] = res.data?.posts || [];
      setPosts(prev => (mode === 'more'
        ? [...prev, ...list.filter(p => !prev.some(x => x._id === p._id))]
        : mergeFromServer(list, prev)));
      setHasMore(!!res.data?.has_more);
      if (mode !== 'more') setPinned(res.data?.pinned || null);
      setCanPost(!!res.data?.can_post);
      setRequiresFollow(!!res.data?.requires_follow);
    } catch (err) {
      console.log('Error loading official posts:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [official._id, posts]);

  useEffect(() => {
    setLoading(true);
    load('initial');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [official._id]);

  useEffect(() => {
    if (refreshTick > 0) load('refresh');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  // Follow / unfollow changes what this user may see: reload the feed
  const followedRef = useRef(official.is_following);
  useEffect(() => {
    if (followedRef.current === official.is_following) return;
    followedRef.current = official.is_following;
    load('refresh');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [official.is_following]);

  /* ---------- Reactions, X / WhatsApp style ----------
   * - A tap flips the button on screen instantly; the network is never waited on.
   * - The server is told the FINAL state ("liked = true/false"), not "toggle", and
   *   only after taps settle (debounced), so 5 quick taps send one correct request.
   * - While this user has an unsynced change on a post, nothing from the server
   *   (refreshes, live counts from others) may overwrite their own reaction.
   */
  const postsRef = useRef<OfficialPost[]>([]);
  postsRef.current = posts;
  // Unsynced intents: postId -> { like?: true|false, love?: true|false }
  const intents = useRef<Record<string, Partial<Record<ReactionType, boolean>>>>({});
  const inflight = useRef<Record<string, number>>({});
  const flushTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const hasPending = (postId: string) =>
    Object.keys(intents.current[postId] || {}).length > 0 || (inflight.current[postId] || 0) > 0;

  // Server data may replace a post only when the user has nothing pending on it
  const mergeFromServer = useCallback((incoming: OfficialPost[], prev: OfficialPost[]) =>
    incoming.map(sp => {
      if (!hasPending(sp._id)) return sp;
      const local = prev.find(p => p._id === sp._id);
      return local ? { ...sp, counts: local.counts, my_reactions: local.my_reactions } : sp;
    }), []);

  const setLocalReaction = (postId: string, type: ReactionType, on: boolean) => {
    setPosts(prev => prev.map(p => {
      if (p._id !== postId) return p;
      const had = p.my_reactions.includes(type);
      if (had === on) return p;
      return {
        ...p,
        my_reactions: on ? [...p.my_reactions, type] : p.my_reactions.filter(r => r !== type),
        counts: { ...p.counts, [type]: Math.max(0, (p.counts[type] || 0) + (on ? 1 : -1)) },
      };
    }));
  };

  const sendReaction = async (postId: string, type: ReactionType, on: boolean, attempt = 1): Promise<void> => {
    inflight.current[postId] = (inflight.current[postId] || 0) + 1;
    try {
      const res = await axios.post(`${API_URL}/officials/posts/${postId}/react`, { type, on });
      inflight.current[postId] -= 1;
      // Synced, unless the user changed it again meanwhile
      if (intents.current[postId]?.[type] === on) delete intents.current[postId][type];
      if (!hasPending(postId) && res.data?.counts) {
        setPosts(prev => prev.map(p => (p._id === postId ? { ...p, counts: res.data.counts, my_reactions: res.data.my_reactions || [] } : p)));
      }
    } catch {
      inflight.current[postId] -= 1;
      if (intents.current[postId]?.[type] !== on) return; // superseded by a newer tap
      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 800 * attempt));
        if (intents.current[postId]?.[type] === on) return sendReaction(postId, type, on, attempt + 1);
        return;
      }
      // Give up: undo on screen, like X does when offline
      delete intents.current[postId][type];
      setLocalReaction(postId, type, !on);
    }
  };

  const flush = (postId: string) => {
    delete flushTimers.current[postId];
    const pending = { ...(intents.current[postId] || {}) };
    (Object.keys(pending) as ReactionType[]).forEach(type => sendReaction(postId, type, !!pending[type]));
  };

  const toggleReaction = (postId: string, type: ReactionType, forceOn?: boolean) => {
    const post = postsRef.current.find(p => p._id === postId);
    if (!post) return;
    const on = forceOn ?? !post.my_reactions.includes(type);
    if (forceOn && post.my_reactions.includes(type)) return; // double-tap never un-likes
    intents.current[postId] = { ...(intents.current[postId] || {}), [type]: on };
    setLocalReaction(postId, type, on);
    if (flushTimers.current[postId]) clearTimeout(flushTimers.current[postId]);
    flushTimers.current[postId] = setTimeout(() => flush(postId), 450);
  };

  // Send anything still queued if the user leaves the page
  useEffect(() => () => {
    Object.keys(flushTimers.current).forEach(id => { clearTimeout(flushTimers.current[id]); flush(id); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Someone else reacted: refresh counts only, and never while this user has a pending change
  useEffect(() => {
    if (!liveReaction || hasPending(liveReaction.postId)) return;
    setPosts(prev => prev.map(p => (p._id === liveReaction.postId ? { ...p, counts: { ...p.counts, ...liveReaction.counts } } : p)));
  }, [liveReaction]);

  const addPost = (post: OfficialPost | undefined) => {
    if (post?._id) setPosts(prev => (prev.some(p => p._id === post._id) ? prev : [post, ...prev]));
  };

  const submitPost = async () => {
    if (posting || !draft.trim()) return;
    setPosting(true);
    try {
      const res = await axios.post(`${API_URL}/officials/${official._id}/posts`, { text: draft.trim() });
      addPost(res.data);
      setDraft('');
    } catch (err: any) {
      AppAlert.alert('Could not post', err.response?.data?.msg || 'Please try again.');
    } finally {
      setPosting(false);
    }
  };

  // Photo (with caption), short video or voice note: one multipart upload
  const submitMediaPost = async (media: ChannelLocalMedia, caption: string) => {
    if (posting) return;
    setPosting(true);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const form = new FormData();
      form.append(media.type === 'image' ? 'image' : 'file', { uri: media.uri, name: media.name, type: media.mime } as any);
      if (media.duration) form.append('duration', String(media.duration));
      if (caption) form.append('text', caption);
      // XMLHttpRequest, not fetch: fetch in this Expo version rejects RN file parts
      const { status, data } = await new Promise<{ status: number; data: any }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_URL}/officials/${official._id}/posts`);
        xhr.setRequestHeader('x-auth-token', token || '');
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.timeout = 120000;
        xhr.onload = () => {
          let parsed: any = {};
          try { parsed = JSON.parse(xhr.responseText || '{}'); } catch {}
          resolve({ status: xhr.status, data: parsed });
        };
        xhr.onerror = () => reject(new Error('Network request failed'));
        xhr.ontimeout = () => reject(new Error('Upload timed out'));
        xhr.send(form as any);
      });
      if (status < 200 || status >= 300 || !data?._id) {
        const msg = data?.msg && (status === 400 || status === 403 || status === 413) ? data.msg : null;
        AppAlert.alert('Could not post', msg || 'Please check your internet and try again.');
        return;
      }
      addPost(data);
    } catch {
      AppAlert.alert('Could not post', 'Please check your internet and try again.');
    } finally {
      setPosting(false);
    }
  };

  const deletePost = (post: OfficialPost) => {
    AppAlert.alert('Delete update?', 'It will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await axios.delete(`${API_URL}/officials/posts/${post._id}`);
            setPosts(prev => prev.filter(p => p._id !== post._id));
          } catch (err: any) {
            AppAlert.alert('Error', err.response?.data?.msg || 'Could not delete');
          }
        },
      },
    ]);
  };

  const sharePost = async (post: OfficialPost) => {
    const who = `${official.name}${official.designation ? ` (${official.designation}${official.ward ? `, Ward ${official.ward}` : ''})` : ''}`;
    const mediaLine = post.media?.url ? `${post.media.type === 'video' ? 'Video' : 'Voice message'}: ${post.media.url}` : '';
    const message = [`${who}`, post.text, post.image_url ? `Photo: ${post.image_url}` : '', mediaLine, 'Shared via Anytime Help']
      .filter(Boolean).join('\n\n');
    try {
      await Share.share({ message, title: who });
    } catch {
      AppAlert.alert('Could not share', 'Please try again.');
    }
  };

  const renderItem = ({ item, index }: { item: OfficialPost; index: number }) => {
    const label = dayLabel(item.createdAt);
    const showDay = index === 0 || dayLabel(posts[index - 1].createdAt) !== label;
    return (
      <View>
        {showDay && (
          <View style={styles.dayPill}><Text style={styles.dayText}>{label}</Text></View>
        )}
        <PostCard post={item} onDoubleTap={() => toggleReaction(item._id, 'love', true)} onOpenVideo={setViewerVideo} onOpenImage={setViewerImage} onVote={vote} />
        <View style={styles.reactRow}>
          {REACTION_ICONS.map(r => (
            <ReactionButton
              key={r.type}
              config={r}
              active={item.my_reactions.includes(r.type)}
              count={item.counts[r.type] || 0}
              onPress={() => toggleReaction(item._id, r.type)}
            />
          ))}
          <TouchableOpacity
            style={styles.reactPill}
            activeOpacity={0.6}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            onPress={() => sharePost(item)}
          >
            <Ionicons name="share-social-outline" size={17} color="#334155" />
            <Text style={styles.reactCount}>Share</Text>
          </TouchableOpacity>
          {canPost && (
            <TouchableOpacity style={[styles.reactPill, { marginLeft: 'auto' }]} activeOpacity={0.7} onPress={() => deletePost(item)}>
              <Ionicons name="trash-outline" size={15} color="#DC2626" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack} activeOpacity={0.7} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={22} color="#0F172A" />
        </TouchableOpacity>
        {/* Photo and name open the official info page */}
        <TouchableOpacity
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
          activeOpacity={0.7}
          onPress={() => { Keyboard.dismiss(); setShowInfo(true); }}
          accessibilityRole="button"
          accessibilityLabel={`${official.name}, official info`}
        >
          <ProfileAvatar
            uri={official.photo}
            size={40}
            name={official.name}
            style={{ backgroundColor: avatarBg }}
            fallback={<Text style={[styles.avatarText, { color: avatarFg }]}>{initials}</Text>}
          />
          <View style={{ flex: 1, marginHorizontal: 10 }}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>{official.name}</Text>
              {official.verified && <VerifiedBadge size={16} style={{ marginLeft: 4 }} />}
            </View>
            <Text style={styles.meta} numberOfLines={1}>{metaText}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.followBtn, official.is_following ? styles.followingBtn : styles.notFollowingBtn]}
          onPress={onToggleFollow}
          disabled={followLoading}
          activeOpacity={0.7}
        >
          {followLoading ? <ActivityIndicator size="small" color="#2563EB" /> : (
            <Text style={[styles.followText, { color: official.is_following ? '#0F172A' : '#2563EB' }]}>
              {official.is_following ? 'Following' : '+ Follow'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={p => p._id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load('refresh'); }} colors={['#2563EB']} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (hasMore && !loadingMore) load('more'); }}
          ListHeaderComponent={
            <View>
              {official.bio ? <Text style={styles.bio}>{official.bio}</Text> : <View style={{ height: 8 }} />}
              {pinned ? (
                <PostCard post={pinned} pinned onDoubleTap={() => toggleReaction(pinned._id, 'love', true)} onOpenVideo={setViewerVideo} onOpenImage={setViewerImage} onVote={vote} />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            requiresFollow ? (
              /* Updates are for followers only */
              <View style={styles.empty}>
                <View style={styles.lockCircle}>
                  <Ionicons name="lock-closed" size={30} color="#2563EB" />
                </View>
                <Text style={styles.emptyTitle}>Follow to see updates</Text>
                <Text style={styles.emptyText}>
                  Updates and status from {official.name} are visible only to followers.
                </Text>
                <TouchableOpacity style={styles.gateFollowBtn} onPress={onToggleFollow} disabled={followLoading} activeOpacity={0.8}>
                  {followLoading ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
                    <>
                      <Ionicons name="add" size={18} color="#FFFFFF" />
                      <Text style={styles.gateFollowText}>Follow {official.name.split(' ')[0]}</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.empty}>
                <Ionicons name="newspaper-outline" size={40} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>No updates yet</Text>
                <Text style={styles.emptyText}>Updates from {official.name} will appear here.</Text>
              </View>
            )
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#2563EB" style={{ marginVertical: 16 }} /> : <View style={{ height: canPost ? composerHeight + 12 : !hasTabBar ? 20 : tabBarSpace }} />}
        />
      )}

      {/* Composer: only the official themself (or Super Admin) sees this */}
      {/* Composer: only the official themself (or Super Admin) sees this.
          Floating liquid glass like the chat; the posts scroll behind it. */}
      {canPost && (
        <ChannelComposer
          value={draft}
          onChangeText={setDraft}
          onSendText={submitPost}
          onSendMedia={submitMediaPost}
          placeholder="Post an update"
          maxLength={3000}
          busy={posting}
          fadeColor="#EEF1F8"
          bottomPadding={keyboardOpen || !hasTabBar ? 0 : tabBarBottom + TAB_BAR_HEIGHT_AND_GAP - 8}
          onHeightChange={(h) => setComposerHeight((prev) => (prev === h ? prev : h))}
        />
      )}

      {showInfo && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 20, elevation: 20 }]}>
          <OfficialInfo
            name={official.name}
            photo={official.photo}
            initials={initials}
            avatarBg={avatarBg}
            avatarFg={avatarFg}
            verified={!!official.verified}
            designation={official.designation}
            ward={official.ward}
            bio={official.bio}
            followersCount={official.followers_count || 0}
            isFollowing={!!official.is_following}
            isMine={!!official.is_mine}
            followLoading={followLoading}
            media={infoMedia}
            onBack={() => setShowInfo(false)}
            onToggleFollow={onToggleFollow}
            onOpenImage={setViewerImage}
            onOpenVideo={(uri) => { pauseVoiceNotes(); setViewerVideo(uri); }}
          />
        </View>
      )}

      <ImageViewer uri={viewerImage} onClose={() => setViewerImage(null)} />
      <VideoViewer uri={viewerVideo} onClose={() => setViewerVideo(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#EEF1F8' },
  header: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF',
    paddingHorizontal: 12, paddingTop: Platform.OS === 'android' ? 12 : 8, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2, marginRight: 10,
  },
  avatar: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontWeight: '800', fontSize: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 16, fontWeight: '800', color: '#0F172A', flexShrink: 1 },
  meta: { fontSize: 12, color: '#64748B', marginTop: 1 },
  followBtn: { height: 34, borderRadius: 17, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', minWidth: 84 },
  followingBtn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  notFollowingBtn: { backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE' },
  followText: { fontSize: 13, fontWeight: '700' },
  listContent: { paddingHorizontal: 12, paddingTop: 4 },
  bio: { textAlign: 'center', color: '#475569', fontSize: 12.5, lineHeight: 18, paddingHorizontal: 20, marginVertical: 14 },
  dayPill: { alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 10 },
  dayText: { fontSize: 11, fontWeight: '800', color: '#334155', letterSpacing: 0.5 },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 18, padding: 8, paddingBottom: 10,
    shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  cardImage: { width: '100%', aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: '#E2E8F0', marginBottom: 8 },
  cardPinned: { borderColor: '#FCD9A8', backgroundColor: '#FFFBF3' },
  pinnedTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6, paddingHorizontal: 4 },
  pinnedText: { fontSize: 10.5, fontWeight: '800', color: '#B45309', letterSpacing: 0.6 },
  poll: { marginTop: 10, gap: 8, paddingHorizontal: 4 },
  pollOption: { borderRadius: 10, borderWidth: 1, borderColor: '#CBD5E1', overflow: 'hidden', minHeight: 42, justifyContent: 'center' },
  pollOptionMine: { borderColor: '#16A34A' },
  pollFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#E2E8F0' },
  pollRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 10 },
  pollText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#0F172A' },
  pollPct: { fontSize: 13, fontWeight: '700', color: '#334155' },
  pollFoot: { fontSize: 11.5, color: '#64748B' },
  cardText: { fontSize: 14.5, color: '#0F172A', lineHeight: 21, paddingHorizontal: 4 },
  cardTime: { alignSelf: 'flex-end', fontSize: 11, color: '#94A3B8', marginTop: 6, marginRight: 4 },
  reactRow: { flexDirection: 'row', gap: 8, marginTop: 8, marginBottom: 6, paddingHorizontal: 2 },
  reactPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#FFFFFF', borderRadius: 16,
    paddingHorizontal: 13, paddingVertical: 8, borderWidth: 1, borderColor: '#E2E8F0',
  },
  reactCount: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  popHeart: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  cardMedia: { marginBottom: 6, paddingHorizontal: 2 },
  empty: { alignItems: 'center', marginTop: 50, paddingHorizontal: 30 },
  lockCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  gateFollowBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18, backgroundColor: '#2563EB',
    paddingHorizontal: 22, height: 44, borderRadius: 22, minWidth: 140, justifyContent: 'center',
  },
  gateFollowText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#334155', marginTop: 10 },
  emptyText: { fontSize: 13, color: '#64748B', textAlign: 'center', marginTop: 4 },
});
